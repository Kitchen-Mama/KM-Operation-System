'use strict';
/*
 * r_d2_gate_fixture.cjs - lane KD, round k (2026-12-20): SYNTHETIC rows for r_d2_gate.test.cjs (migration 0033 gate).
 * Adds ONE batch SYNG-B7 on top of the round j fixture (r_d2_4b_fixture.cjs, read only, not edited). The batch uses the 0003
 * header snapshot (header names only) like SYN4B-B1, so the column indexes are FX.FC_HEADERS / FX.LS_HEADERS + 1.
 * Every id is SYNG- prefixed. No business row, no Live data.
 *   T3 rows: ECMAScript-blank binding status that SQL btrim keeps (U+3000, TAB).
 *   read failure rows: cells landed with cell_kind ERROR (text that looks blank, and '#N/A').
 *   T1 rows: listing conditions 'new', 'like_new', spaces only, no cell (RC-5 vs the 0007 D1 views vs D1 NORMALIZE).
 */
const FX = require('./r_d2_4b_fixture.cjs');

const BATCH = 'SYNG-B7';
const SNAP = FX.REAL_SNAP;
const IDEO = String.fromCharCode(0x3000), NBSP = String.fromCharCode(0x00A0), TAB = String.fromCharCode(9);
const ERR = (v) => ({ v, kind: 'ERROR' });   // a cell the loader marked as a read error (original text kept)
const val = (x) => (x !== null && typeof x === 'object' ? x.v : x);
const kind = (x) => (x !== null && typeof x === 'object' ? x.kind : x === null ? 'BLANK' : x === '' ? 'EMPTY_STRING' : 'TEXT');

const SCOPE = FX.SCOPE;
const L = (n, id, sku, cond) => Object.assign({ batch: BATCH, row: n, marketplace_sku_id: id, sku, inventory_condition: cond }, SCOPE);
const LISTINGS = [
  L(2, 'SYNG-MS-LOW', 'SYNG-SKU-L', 'new'),          // RC-5: INVALID (case-sensitive); D1 NORMALIZE: NEW
  L(3, 'SYNG-MS-BL', 'SYNG-SKU-BL', '   '),          // RC-5: NEW + RC5 marker; 0007 D1 RETAIN view: NON_CANONICAL_HELD
  L(4, 'SYNG-MS-NULL', 'SYNG-SKU-N', undefined),     // no cell: RC-5 NEW + RC5 marker; 0007 D1 view: UNSTATED_PENDING_MR08
  L(5, 'SYNG-MS-ERR', 'SYNG-SKU-ERR', ERR(' ')),     // read error whose text looks blank
  L(6, 'SYNG-MS-LN', 'SYNG-SKU-LN', 'like_new')      // RC-5: INVALID; D1 NORMALIZE: LIKE_NEW (never NEW)
];

// expect = reading under D1 = RETAIN (fc_condition_4b and condition.ts on the cell TEXT); op = in the operational 4B set with
// D1 RETAIN + D5 NORMALIZE; d5retain = still there with D5 RETAIN; d1norm = effective condition under D1 NORMALIZE
const F = (row, id, sku, m, c, s, expect, op, extra) => Object.assign({ batch: BATCH, row, forecast_id: id, year: '2026', sku, marketplace_sku_id: m,
  inventory_condition: c, forecast_binding_status: s, total_fc: '100', expect, op }, SCOPE, extra || {});
const R = (eff, basis, compat, lmark) => ({ status: 'RESOLVED', eff, basis, compat: compat || null, lmark: lmark || null, reason: null });
const X = (status, reason) => ({ status, eff: null, basis: null, compat: null, lmark: null, reason });
const NEW4B = R('NEW', 'LEGACY_BLANK_FC_DEFAULT', 'LEGACY_BLANK_FC_DEFAULT');
const FC_ROWS = [
  F(2, 'SYNG-FC-01', 'SYNG-SKU-U1', '', '', IDEO, NEW4B, true, { t3: true }),                          // binding U+3000: JS blank
  F(3, 'SYNG-FC-02', 'SYNG-SKU-U2', '', null, TAB, NEW4B, true, { t3: true }),                         // binding TAB: JS blank
  F(4, 'SYNG-FC-03', 'SYNG-SKU-U3', '', '', NBSP + 'Review_Required' + IDEO, X('EXCLUDED', 'FC_REVIEW_REQUIRED'), false),
  F(5, 'SYNG-FC-04', 'SYNG-SKU-U4', '', ERR(' '), '', NEW4B, false, { readError: 'fc' }),             // text reads as 4B NEW; ERROR cell
  F(6, 'SYNG-FC-05', 'SYNG-SKU-U5', '', ERR('#N/A'), '', X('INVALID', 'FC_CONDITION_INVALID'), false, { readError: 'fc' }),
  F(7, 'SYNG-FC-06', 'SYNG-SKU-ERR', 'SYNG-MS-ERR', '', 'BOUND', R('NEW', 'TRUSTED_LISTING', null, 'RC5_LISTING_BLANK_DEFAULT'), false, { readError: 'listing' }),
  F(8, 'SYNG-FC-07', 'SYNG-SKU-L', 'SYNG-MS-LOW', '', 'BOUND', X('INVALID', 'LISTING_CONDITION_INVALID'), false, { d1norm: 'NEW' }),
  F(9, 'SYNG-FC-08', 'SYNG-SKU-BL', 'SYNG-MS-BL', '', 'BOUND', R('NEW', 'TRUSTED_LISTING', null, 'RC5_LISTING_BLANK_DEFAULT'), true),
  F(10, 'SYNG-FC-09', 'SYNG-SKU-N', 'SYNG-MS-NULL', '', 'BOUND', R('NEW', 'TRUSTED_LISTING', null, 'RC5_LISTING_BLANK_DEFAULT'), true),
  F(11, 'SYNG-FC-10', 'SYNG-SKU-LN', 'SYNG-MS-LN', '', 'BOUND', X('INVALID', 'LISTING_CONDITION_INVALID'), false, { d1norm: 'LIKE_NEW' }),
  F(12, 'SYNG-FC-11', 'SYNG-SKU-U11', '', 'Like_New' + IDEO, '', R('LIKE_NEW', 'FC_EXPLICIT'), false),
  F(13, 'SYNG-FC-12', 'SYNG-SKU-U12', '', IDEO + 'new', '', R('NEW', 'FC_EXPLICIT'), true)
];

const q = (v) => (v === null || v === undefined ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'");
function sqlLoad() {
  const out = [];
  out.push(`INSERT INTO raw.import_batch (batch_id, header_snapshot_id, source_name, is_synthetic, data_authorization) VALUES (${q(BATCH)}, ${q(SNAP)}, 'SYNG fixture (r_d2_gate_fixture.cjs)', true, 'SYNTHETIC_ONLY');`);
  const row = (sheet, hdr, r, cells) => {
    out.push(`INSERT INTO raw.source_row (batch_id, header_snapshot_id, sheet, source_row_number, row_identity) VALUES (${q(BATCH)}, ${q(SNAP)}, ${q(sheet)}, ${r.row}, ${q(sheet + '!R' + r.row)});`);
    for (const [name, x] of Object.entries(cells)) {
      if (x === undefined) continue;
      const idx = hdr.indexOf(name); if (idx < 0) throw new Error('fixture header ' + name);
      out.push(`INSERT INTO raw.source_cell (batch_id, header_snapshot_id, sheet, source_row_number, column_index, original_value, cell_kind) VALUES (${q(BATCH)}, ${q(SNAP)}, ${q(sheet)}, ${r.row}, ${idx + 1}, ${q(val(x))}, ${q(kind(x))});`);
    }
  };
  for (const l of LISTINGS) row('marketplace_skus', FX.headersOf('SYN4B-B1', 'marketplace_skus'), l, { marketplace_sku_id: l.marketplace_sku_id, sku: l.sku, company: l.company, country: l.country, marketplace: l.marketplace, inventory_condition: l.inventory_condition });
  for (const f of FC_ROWS) row('fc_regular_forecast', FX.headersOf('SYN4B-B1', 'fc_regular_forecast'), f, { forecast_id: f.forecast_id, year: f.year, company: f.company, country: f.country, marketplace: f.marketplace, sku: f.sku, total_fc: f.total_fc,
    marketplace_sku_id: f.marketplace_sku_id, inventory_condition: f.inventory_condition, forecast_binding_status: f.forecast_binding_status });
  return out.join('\n') + '\n';
}

// TS side: condition.ts input for the same rows. The TS cell model has no ERROR kind: the cell TEXT is given, as a reader that
// ignores the kind would pass it (this is exactly the gap 0033's operational read-error rule closes).
const cell = (x) => ({ kind: 'VALUE', raw: x === undefined ? null : val(x) });
function listingView() {
  const by = new Map();
  for (const l of LISTINGS) by.set(l.marketplace_sku_id, { source_row_id: BATCH + '#' + l.row, marketplace_sku_id: l.marketplace_sku_id, company: l.company, country: l.country, marketplace: l.marketplace, sku: l.sku, raw_inventory_condition: l.inventory_condition === undefined ? null : val(l.inventory_condition) });
  return { status: 'OK', snapshot_id: BATCH, by_id: by };
}
function tsRow(f) {
  return { fc_source_status: 'OK', fc_snapshot_id: BATCH, source_row_id: String(f.row), year: cell(f.year), company: cell(f.company), country: cell(f.country), marketplace: cell(f.marketplace), sku: cell(f.sku), qty: cell(f.total_fc),
    inventory_condition: cell(f.inventory_condition), forecast_binding_status: cell(f.forecast_binding_status), marketplace_sku_id: cell(f.marketplace_sku_id),
    lineage: { forecast_id: cell(f.forecast_id) } };
}
/** a synthetic BOUND FC row for one listing (scope equal, condition blank), to read the listing alone through condition.ts */
function tsProbeForListing(l, raw) {
  const v = (x) => ({ kind: 'VALUE', raw: x });
  return { row: { fc_source_status: 'OK', fc_snapshot_id: 'PROBE', source_row_id: 'PROBE', year: v('2026'), company: v(l.company), country: v(l.country), marketplace: v(l.marketplace), sku: v(l.sku), qty: v('1'),
    inventory_condition: v(''), forecast_binding_status: v('BOUND'), marketplace_sku_id: v(l.marketplace_sku_id) },
    listing: { status: 'OK', snapshot_id: 'PROBE', by_id: new Map([[l.marketplace_sku_id, { source_row_id: 'PROBE', marketplace_sku_id: l.marketplace_sku_id, company: l.company, country: l.country, marketplace: l.marketplace, sku: l.sku, raw_inventory_condition: raw }]]) } };
}

module.exports = { BATCH, LISTINGS, FC_ROWS, sqlLoad, tsRow, listingView, tsProbeForListing, IDEO, NBSP, TAB };
