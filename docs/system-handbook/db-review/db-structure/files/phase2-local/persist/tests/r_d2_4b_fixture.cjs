'use strict';
/*
 * r_d2_4b_fixture.cjs - lane JB, round j (2026-12-20): SYNTHETIC fixture for the R-D2 / Owner 4B suite (r_d2_4b.test.cjs).
 * ONE definition feeds both sides:
 *   - sqlLoad(): INSERTs into raw.header_snapshot / header_column / import_batch / source_row / source_cell (the generic
 *     landing of 0002), so staging.land_fc_regular_forecast / land_marketplace_skus pivot exactly like a landed export;
 *   - tsInputs(): the FcRowInput / ListingView values fc/src/condition.ts resolveFcCondition() takes for the same rows
 *     (Cell ABSENT exactly when the batch header lacks the column; listing status MISSING when the batch has no listing header).
 * Every id / value is SYN4B- prefixed or a vocabulary literal. No business row, no Live data.
 * Rows marked dbOnly have a state the TS input model cannot express (duplicate header text, duplicate listing id); they are
 * checked against their own expected value and kept out of the TS parity comparison.
 */

const WS_IDEO = String.fromCharCode(0x3000);   // ideographic space: blank for ECMAScript trim, NOT for btrim()
const DOTLESS_I = String.fromCharCode(0x0131); // JS 'ı'.toUpperCase() === 'I'
const NBSP = String.fromCharCode(0x00A0);

const REAL_SNAP = 'SNAP-LIVE-ROW1-20261217';   // the 0003 header snapshot (header names only, 0 business rows)
const FC_HEADERS = ['forecast_id', 'year', 'company', 'country', 'marketplace', 'sku', 'category', 'series', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul',
  'aug', 'sep', 'oct', 'nov', 'dec', 'total_fc', 'fc_share', 'forecast_status', 'source', 'created_at', 'updated_at', 'marketplace_sku_id', 'site_sku',
  'inventory_condition', 'forecast_binding_status'];
const LS_HEADERS = ['marketplace_sku_id', 'marketplace_id', 'sku', 'company', 'country', 'marketplace', 'site_sku', 'marketplace_product_id', 'currency',
  'marketplace_sku_status', 'replenishment_model', 'fulfillment_model', 'launch_date', 'created_at', 'updated_at', 'inventory_condition'];

// synthetic header snapshots (only the six-column relevant variations)
const SNAPS = {
  'SYN4B-SNAP-NOCOND': { fc: FC_HEADERS.filter((h) => h !== 'inventory_condition'), ls: LS_HEADERS },
  'SYN4B-SNAP-NOBIND': { fc: FC_HEADERS.filter((h) => h !== 'forecast_binding_status'), ls: LS_HEADERS },
  'SYN4B-SNAP-NOMSID': { fc: FC_HEADERS.filter((h) => h !== 'marketplace_sku_id'), ls: LS_HEADERS },
  'SYN4B-SNAP-NOLIST': { fc: FC_HEADERS, ls: [] },
  'SYN4B-SNAP-DUPCOND': { fc: FC_HEADERS.concat(['inventory_condition']), ls: LS_HEADERS }
};
const BATCHES = [
  { id: 'SYN4B-B1', snap: REAL_SNAP }, { id: 'SYN4B-B2', snap: 'SYN4B-SNAP-NOCOND' }, { id: 'SYN4B-B3', snap: 'SYN4B-SNAP-NOBIND' },
  { id: 'SYN4B-B4', snap: 'SYN4B-SNAP-NOMSID' }, { id: 'SYN4B-B5', snap: 'SYN4B-SNAP-NOLIST' }, { id: 'SYN4B-B6', snap: 'SYN4B-SNAP-DUPCOND' }
];
function headersOf(batchId, sheet) {
  const b = BATCHES.find((x) => x.id === batchId);
  if (b.snap === REAL_SNAP) return sheet === 'fc_regular_forecast' ? FC_HEADERS : LS_HEADERS;
  return sheet === 'fc_regular_forecast' ? SNAPS[b.snap].fc : SNAPS[b.snap].ls;
}

const SCOPE = { company: 'SYN4B-CO-A', country: 'SYN4B-C1', marketplace: 'SYN4B-M1' };
const L = (n, id, sku, cond, extra) => Object.assign({ batch: 'SYN4B-B1', row: n, marketplace_sku_id: id, sku, inventory_condition: cond }, SCOPE, extra || {});
const LISTINGS = [
  L(2, 'SYN4B-MS-1', 'SYN4B-SKU-A', 'NEW'),
  L(3, 'SYN4B-MS-2', 'SYN4B-SKU-B', 'LIKE_NEW'),
  L(4, 'SYN4B-MS-3', 'SYN4B-SKU-C', null),            // blank listing: RC-5 NEW (marker RC5_LISTING_BLANK_DEFAULT)
  L(5, 'SYN4B-MS-4', 'SYN4B-SKU-D', ' new'),          // non-canonical: TS parse is trimmed + case-sensitive -> INVALID
  L(6, 'SYN4B-MS-5', 'SYN4B-SKU-E', 'NEW'),           // FC-A pair listing (the only New listing of scope SKU-E)
  L(7, 'SYN4B-MS-DUP', 'SYN4B-SKU-F', 'NEW'),
  L(8, 'SYN4B-MS-DUP', 'SYN4B-SKU-F', 'NEW'),         // duplicate id in one batch (DB-only state)
  L(9, 'SYN4B-MS-7', 'SYN4B-SKU-G', 'NEW'),
  L(10, 'SYN4B-MS-8', 'SYN4B-SKU-H', 'NEW'),
  // listings for the header-variation batches (same ids, own batch)
  L(2, 'SYN4B-MS-1', 'SYN4B-SKU-A', 'NEW', { batch: 'SYN4B-B2' }), L(2, 'SYN4B-MS-1', 'SYN4B-SKU-A', 'NEW', { batch: 'SYN4B-B3' }),
  L(2, 'SYN4B-MS-1', 'SYN4B-SKU-A', 'NEW', { batch: 'SYN4B-B4' }), L(2, 'SYN4B-MS-1', 'SYN4B-SKU-A', 'NEW', { batch: 'SYN4B-B6' })
];

// FC rows: c = inventory_condition, s = forecast_binding_status, m = marketplace_sku_id; undefined = no cell written (present
// header -> pivot NULL = blank). expect = the 4B reading (status / effective / basis / compat / listing marker / reason).
const F = (batch, row, id, sku, m, c, s, expect, extra) => Object.assign({ batch, row, forecast_id: id, year: '2026', sku, marketplace_sku_id: m,
  inventory_condition: c, forecast_binding_status: s, total_fc: '100', expect }, SCOPE, extra || {});
const R = (eff, basis, compat, lmark) => ({ status: 'RESOLVED', eff, basis, compat: compat || null, lmark: lmark || null, reason: null });
const X = (status, reason) => ({ status, eff: null, basis: null, compat: null, lmark: null, reason });
const NEW4B = R('NEW', 'LEGACY_BLANK_FC_DEFAULT', 'LEGACY_BLANK_FC_DEFAULT');
const FC_ROWS = [
  F('SYN4B-B1', 2, 'SYN4B-FC-01', 'SYN4B-SKU-U1', '', null, '', NEW4B),                          // blank cell, unbound -> 4B NEW
  F('SYN4B-B1', 3, 'SYN4B-FC-02', 'SYN4B-SKU-U2', null, '', null, NEW4B),                        // empty string
  F('SYN4B-B1', 4, 'SYN4B-FC-03', 'SYN4B-SKU-U3', '  ', '   ', '', NEW4B),                       // whitespace only
  F('SYN4B-B1', 5, 'SYN4B-FC-04', 'SYN4B-SKU-U4', NBSP, WS_IDEO, '', NEW4B),                    // ECMAScript-trim blank (btrim is not)
  F('SYN4B-B1', 6, 'SYN4B-FC-05', 'SYN4B-SKU-U5', '', 'LIKE_NEW', '', R('LIKE_NEW', 'FC_EXPLICIT')),   // Like New is never NEW
  F('SYN4B-B1', 7, 'SYN4B-FC-06', 'SYN4B-SKU-U6', '', ' like_new ', '', R('LIKE_NEW', 'FC_EXPLICIT')),
  F('SYN4B-B1', 8, 'SYN4B-FC-07', 'SYN4B-SKU-U7', '', 'NEW', '', R('NEW', 'FC_EXPLICIT')),          // explicit, no marker
  F('SYN4B-B1', 9, 'SYN4B-FC-08', 'SYN4B-SKU-U8', '', '', 'REVIEW_REQUIRED', X('EXCLUDED', 'FC_REVIEW_REQUIRED')),
  F('SYN4B-B1', 10, 'SYN4B-FC-09', 'SYN4B-SKU-U9', '', null, ' review_required ', X('EXCLUDED', 'FC_REVIEW_REQUIRED')),
  F('SYN4B-B1', 11, 'SYN4B-FC-10', 'SYN4B-SKU-U10', '', 'USED', '', X('INVALID', 'FC_CONDITION_INVALID')),
  F('SYN4B-B1', 12, 'SYN4B-FC-11', 'SYN4B-SKU-U11', '', '', 'BOUND', X('UNKNOWN', 'FC_BINDING_INCONSISTENT')),
  F('SYN4B-B1', 13, 'SYN4B-FC-12', 'SYN4B-SKU-U12', '', '', 'WHATEVER', X('UNKNOWN', 'FC_BINDING_STATUS_UNRECOGNIZED')),
  F('SYN4B-B1', 14, 'SYN4B-FC-13', 'SYN4B-SKU-A', 'SYN4B-MS-1', '', 'BOUND', R('NEW', 'TRUSTED_LISTING')),
  F('SYN4B-B1', 15, 'SYN4B-FC-14', 'SYN4B-SKU-B', 'SYN4B-MS-2', '', 'BOUND', R('LIKE_NEW', 'TRUSTED_LISTING')),
  F('SYN4B-B1', 16, 'SYN4B-FC-15', 'SYN4B-SKU-C', 'SYN4B-MS-3', '', 'BOUND', R('NEW', 'TRUSTED_LISTING', null, 'RC5_LISTING_BLANK_DEFAULT')),
  F('SYN4B-B1', 17, 'SYN4B-FC-16', 'SYN4B-SKU-D', 'SYN4B-MS-4', '', 'BOUND', X('INVALID', 'LISTING_CONDITION_INVALID')),
  F('SYN4B-B1', 18, 'SYN4B-FC-17', 'SYN4B-SKU-A', 'SYN4B-MS-1', 'LIKE_NEW', 'BOUND', X('INVALID', 'FC_LISTING_CONDITION_MISMATCH')),
  F('SYN4B-B1', 19, 'SYN4B-FC-18', 'SYN4B-SKU-O', 'SYN4B-MS-ORPHAN', '', 'BOUND', X('UNKNOWN', 'FC_LISTING_BINDING_UNRESOLVED')),
  F('SYN4B-B1', 20, 'SYN4B-FC-19', 'SYN4B-SKU-WRONG', 'SYN4B-MS-7', '', 'BOUND', X('INVALID', 'FC_LISTING_SCOPE_MISMATCH')),
  F('SYN4B-B1', 21, 'SYN4B-FC-20', 'SYN4B-SKU-A', 'SYN4B-MS-1', '', 'REVIEW_REQUIRED', X('EXCLUDED', 'FC_REVIEW_REQUIRED')),
  // Owner FC-A pair: one unbound blank row + one BOUND row on the only New listing of the scope, equal qty -> one demand (TS reconcile)
  F('SYN4B-B1', 22, 'SYN4B-FC-21', 'SYN4B-SKU-E', '', '', '', NEW4B, { total_fc: '100' }),
  F('SYN4B-B1', 23, 'SYN4B-FC-22', 'SYN4B-SKU-E', 'SYN4B-MS-5', '', 'BOUND', R('NEW', 'TRUSTED_LISTING'), { total_fc: '100.000', year: '2026' }),
  F('SYN4B-B1', 24, 'SYN4B-FC-23', 'SYN4B-SKU-A', ' SYN4B-MS-1 ', '', 'BOUND', R('NEW', 'TRUSTED_LISTING'), { year: '2027' }),   // padded id
  F('SYN4B-B1', 25, 'SYN4B-FC-24', 'SYN4B-SKU-F', 'SYN4B-MS-DUP', '', 'BOUND', X('UNKNOWN', 'FC_LISTING_BINDING_AMBIGUOUS'), { dbOnly: 'duplicate listing id in one batch (a TS Map cannot hold it)' }),
  F('SYN4B-B1', 26, 'SYN4B-FC-25', 'SYN4B-SKU-U25', '', 'l' + DOTLESS_I + 'ke_new', '', R('LIKE_NEW', 'FC_EXPLICIT')),   // JS toUpperCase maps the dotless i
  F('SYN4B-B1', 27, 'SYN4B-FC-26', 'SYN4B-SKU-U26', '', '', 'bound ', X('UNKNOWN', 'FC_BINDING_INCONSISTENT')),
  F('SYN4B-B1', 28, 'SYN4B-FC-27', 'SYN4B-SKU-H', 'SYN4B-MS-8', '', 'bound', R('NEW', 'TRUSTED_LISTING')),           // D5 RETAIN holds it, NORMALIZE counts it
  F('SYN4B-B1', 29, 'SYN4B-FC-28', 'SYN4B-SKU-U28', '', 'New', '', R('NEW', 'FC_EXPLICIT')),
  F('SYN4B-B1', 30, 'SYN4B-FC-29', 'SYN4B-SKU-U29', '', undefined, undefined, NEW4B, { noCells: true }),                // present headers, no cell written at all
  // header variations: a missing column is UNKNOWN, never blank, never NEW
  F('SYN4B-B2', 2, 'SYN4B-FC-31', 'SYN4B-SKU-U31', '', null, '', X('UNKNOWN', 'FC_CONDITION_COLUMN_MISSING')),
  F('SYN4B-B3', 2, 'SYN4B-FC-41', 'SYN4B-SKU-U41', '', '', null, X('UNKNOWN', 'FC_BINDING_STATUS_COLUMN_MISSING')),
  F('SYN4B-B4', 2, 'SYN4B-FC-51', 'SYN4B-SKU-U51', null, '', '', X('UNKNOWN', 'FC_BINDING_COLUMN_MISSING')),
  F('SYN4B-B5', 2, 'SYN4B-FC-61', 'SYN4B-SKU-A', 'SYN4B-MS-1', '', 'BOUND', X('UNKNOWN', 'LISTING_SOURCE_MISSING')),
  F('SYN4B-B5', 3, 'SYN4B-FC-62', 'SYN4B-SKU-U62', '', '', '', NEW4B),                 // unbound needs no listing source
  F('SYN4B-B6', 2, 'SYN4B-FC-71', 'SYN4B-SKU-U71', '', '', '', X('UNKNOWN', 'FC_CONDITION_COLUMN_DUPLICATED'), { dbOnly: 'duplicate header text (a TS Cell cannot hold two columns)' })
];

// ---------------------------------------------------------------------------------------------------------------- SQL side
const q = (v) => (v === null || v === undefined ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'");
function kindOf(v) { return v === null ? 'BLANK' : v === '' ? 'EMPTY_STRING' : 'TEXT'; }
function sqlLoad() {
  const out = [];
  for (const [snap, h] of Object.entries(SNAPS)) {
    out.push(`INSERT INTO raw.header_snapshot (header_snapshot_id, source_ref, captured_note, is_synthetic) VALUES (${q(snap)}, 'SYN4B fixture (r_d2_4b_fixture.cjs)', 'SYNTHETIC header variation', true);`);
    h.fc.forEach((name, i) => out.push(`INSERT INTO raw.header_column VALUES (${q(snap)}, 'fc_regular_forecast', ${i + 1}, ${q(name)});`));
    h.ls.forEach((name, i) => out.push(`INSERT INTO raw.header_column VALUES (${q(snap)}, 'marketplace_skus', ${i + 1}, ${q(name)});`));
  }
  for (const b of BATCHES) out.push(`INSERT INTO raw.import_batch (batch_id, header_snapshot_id, source_name, is_synthetic, data_authorization) VALUES (${q(b.id)}, ${q(b.snap)}, 'SYN4B fixture', true, 'SYNTHETIC_ONLY');`);
  const row = (sheet, r, cells) => {
    const snap = BATCHES.find((b) => b.id === r.batch).snap;
    out.push(`INSERT INTO raw.source_row (batch_id, header_snapshot_id, sheet, source_row_number, row_identity) VALUES (${q(r.batch)}, ${q(snap)}, ${q(sheet)}, ${r.row}, ${q(sheet + '!R' + r.row)});`);
    const hdr = headersOf(r.batch, sheet);
    for (const [name, v] of Object.entries(cells)) {
      if (v === undefined) continue;
      const idx = hdr.indexOf(name);
      if (idx < 0) continue;   // the batch header lacks this column: nothing can be landed under it
      out.push(`INSERT INTO raw.source_cell (batch_id, header_snapshot_id, sheet, source_row_number, column_index, original_value, cell_kind) VALUES (${q(r.batch)}, ${q(snap)}, ${q(sheet)}, ${r.row}, ${idx + 1}, ${q(v)}, ${q(kindOf(v))});`);
    }
  };
  for (const l of LISTINGS) row('marketplace_skus', l, { marketplace_sku_id: l.marketplace_sku_id, sku: l.sku, company: l.company, country: l.country, marketplace: l.marketplace, inventory_condition: l.inventory_condition });
  for (const f of FC_ROWS) {
    const cells = f.noCells ? { forecast_id: f.forecast_id, year: f.year, company: f.company, country: f.country, marketplace: f.marketplace, sku: f.sku, total_fc: f.total_fc }
      : { forecast_id: f.forecast_id, year: f.year, company: f.company, country: f.country, marketplace: f.marketplace, sku: f.sku, total_fc: f.total_fc,
        marketplace_sku_id: f.marketplace_sku_id, inventory_condition: f.inventory_condition, forecast_binding_status: f.forecast_binding_status };
    row('fc_regular_forecast', f, cells);
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------------------------- TS side
function cellOf(batch, name, v) {
  if (headersOf(batch, 'fc_regular_forecast').indexOf(name) < 0) return { kind: 'ABSENT' };
  return { kind: 'VALUE', raw: v === undefined ? null : v };
}
function listingView(batch) {
  const lh = headersOf(batch, 'marketplace_skus');
  const need = ['marketplace_sku_id', 'inventory_condition', 'company', 'country', 'marketplace', 'sku'];
  if (!need.every((h) => lh.indexOf(h) >= 0)) return { status: 'MISSING', snapshot_id: null, by_id: new Map() };
  const by = new Map();
  for (const l of LISTINGS.filter((x) => x.batch === batch)) {
    const id = String(l.marketplace_sku_id || '').trim(); if (!id) continue;
    by.set(id, { source_row_id: batch + '#' + l.row, marketplace_sku_id: id, company: l.company, country: l.country, marketplace: l.marketplace, sku: l.sku, raw_inventory_condition: l.inventory_condition });
  }
  return { status: 'OK', snapshot_id: batch, by_id: by };
}
function tsRow(f) {
  const v = (name) => cellOf(f.batch, name, f.noCells && ['marketplace_sku_id', 'inventory_condition', 'forecast_binding_status'].includes(name) ? undefined : f[name]);
  return {
    fc_source_status: 'OK', fc_snapshot_id: f.batch, source_row_id: String(f.row),
    year: v('year'), company: v('company'), country: v('country'), marketplace: v('marketplace'), sku: v('sku'), qty: v('total_fc'),
    inventory_condition: v('inventory_condition'), forecast_binding_status: v('forecast_binding_status'), marketplace_sku_id: v('marketplace_sku_id'),
    lineage: { forecast_id: v('forecast_id'), site_sku: { kind: 'VALUE', raw: null }, source: { kind: 'VALUE', raw: null }, forecast_status: { kind: 'VALUE', raw: null },
      created_at: { kind: 'VALUE', raw: null }, updated_at: { kind: 'VALUE', raw: null } }
  };
}

module.exports = { REAL_SNAP, SNAPS, BATCHES, LISTINGS, FC_ROWS, SCOPE, sqlLoad, tsRow, listingView, headersOf, WS_IDEO, DOTLESS_I, NBSP };
