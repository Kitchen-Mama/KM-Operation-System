'use strict';
// A2: pure synthetic checks of the Carrier candidate. Synthetic data only; no product JS/GS, no SQL, no I/O except
// reading this candidate's own generated files and writing evidence/checks-<label>.json.
// Usage: node --require <no-io-guard> tests/carrier-checks.cjs <label>
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
function suite(X, M) {
const results = [];
function check(id, group, what, fn) {
  let pass = false, observed;
  try { const r = fn(); pass = r.pass === true; observed = r.observed; } catch (e) { observed = 'THREW ' + e.message; }
  results.push({ id, group, what, pass, observed });
}
const T = name => M.TABLES.find(t => t.table === name);
const col = (t, c) => T(t).columns.find(x => x.column === c);

// ---------- S: structure of the recommendation ----------
check('S01', 'structure', 'exactly five physical tables, no fee table', () => {
  const names = M.TABLES.map(t => t.table);
  return { pass: names.length === 5 && !names.some(n => /fee/.test(n)) && names.join() === 'carriers,carrier_services,carrier_service_lead_times,carrier_service_slots,carrier_rate_cards', observed: names };
});
check('S02', 'structure', 'column counts 19/16/14/15/32 = 96', () => {
  const n = M.TABLES.map(t => t.columns.length);
  return { pass: n.join() === '19,16,14,15,32' && n.reduce((a, b) => a + b) === 96, observed: n };
});
check('S03', 'structure', 'every one of 104 legacy columns has exactly one destination, none unmapped', () => {
  const L = M.legacyMap(); const keys = new Set(L.map(r => r.legacy_table + '.' + r.legacy_column));
  return { pass: L.length === 104 && keys.size === 104 && L.every(r => r.action !== 'UNMAPPED' && r.target), observed: { rows: L.length, unique: keys.size } };
});
check('S04', 'structure', 'legacy child PKs and carrier_id are preserved unchanged', () => {
  const L = M.legacyMap();
  const want = ['carriers.carrier_id', 'carrier_lead_times.lead_time_id', 'carrier_service_schedules.service_schedule_id', 'carrier_rate_cards.rate_card_id'];
  const ok = want.every(w => L.some(r => r.legacy_table + '.' + r.legacy_column === w && r.action === 'KEEP_SAME_NAME' && r.id_handling === 'LEGACY_ID_PRESERVED'));
  return { pass: ok, observed: want };
});
check('S05', 'structure', 'D15 six service columns are PENDING_D15 with no default applied as approved', () => {
  const d15 = T('carrier_services').columns.filter(c => c.column_state === 'PENDING_D15').map(c => c.column);
  const ok = d15.join() === 'service_name,default_schedule_timezone,is_active,note,created_at,updated_at'
    && T('carrier_services').columns.filter(c => c.column_state === 'PENDING_D15').every(c => c.rule_state === 'OPEN' && (!c.default_proposal || /if approved/.test(c.default_proposal)));
  return { pass: ok, observed: d15 };
});
check('S06', 'structure', 'lead times, slots and rates reference service_id only (no slot or lead-time link on rates)', () => {
  const kids = ['carrier_service_lead_times', 'carrier_service_slots', 'carrier_rate_cards'];
  const ok = kids.every(k => T(k).fks[0].startsWith('service_id -> carrier_services'))
    && !T('carrier_rate_cards').columns.some(c => /service_schedule_id|lead_time_id/.test(c.column))
    && !T('carrier_service_slots').columns.some(c => /rate_card_id|lead_time_id|unit_rate/.test(c.column));
  return { pass: ok, observed: kids.map(k => T(k).fks[0]) };
});
check('S07', 'structure', 'route facts live only on carrier_services (children do not repeat them)', () => {
  const facts = ['carrier_id', 'origin_country', 'origin_region', 'origin_city', 'destination_country', 'destination_region', 'shipping_method', 'last_mile_delivery'];
  const leak = ['carrier_service_lead_times', 'carrier_service_slots', 'carrier_rate_cards'].flatMap(k => T(k).columns.filter(c => facts.includes(c.column)).map(c => k + '.' + c.column));
  return { pass: leak.length === 0 && facts.every(f => col('carrier_services', f)), observed: leak };
});
check('S08', 'structure', 'origin_country NOT NULL and origin_city nullable on services (Q1)', () => {
  const a = col('carrier_services', 'origin_country'), b = col('carrier_services', 'origin_city');
  return { pass: a.nullable === 'NOT NULL' && b.nullable === 'NULL' && a.rule_state === 'CONFIRMED', observed: [a.nullable, b.nullable] };
});
check('S09', 'structure', 'USD default applies to new rows only; fuel percent and per-ticket fees are CONFIRMED; open parts tagged QA-2', () => {
  const cur = col('carrier_rate_cards', 'currency'), f = col('carrier_rate_cards', 'fuel_surcharge'), cu = col('carrier_rate_cards', 'customs_fee'), d = col('carrier_rate_cards', 'doc_fee');
  const ok = /NEW rows only/.test(cur.default_proposal) && /not auto-filled/.test(cur.default_proposal)
    && [f, cu, d].every(x => x.rule_state === 'CONFIRMED' && /QA-2/.test(x.pending)) && /PERCENT/.test(f.unit_meaning) && /PER SHIPMENT\/TICKET/.test(cu.unit_meaning + d.unit_meaning);
  return { pass: ok, observed: { def: cur.default_proposal } };
});
check('S10', 'structure', 'postal columns are text and never numeric', () => {
  const p = ['destination_postal_code_start', 'destination_postal_code_end'].map(c => col('carrier_rate_cards', c).type);
  return { pass: p.every(t => t === 'text'), observed: p };
});
check('S11', 'structure', 'weekday columns carry no applied CHECK while the encoding is open', () => {
  const w = ['cargo_cutoff_weekday', 'scheduled_departure_weekday'].map(c => col('carrier_service_slots', c));
  return { pass: w.every(c => c.rule_state === 'OPEN' && !/CHECK/.test(c.key_candidate) && /encoding/.test(c.pending)), observed: w.map(c => c.key_candidate) };
});
check('S12', 'structure', 'no slot interval/recurrence column exists (fixed weekdays only)', () => {
  const bad = T('carrier_service_slots').columns.filter(c => /interval|recurr|every|hours/.test(c.column));
  return { pass: bad.length === 0, observed: bad.map(c => c.column) };
});
check('S13', 'structure', 'generated files match the model (CSV row counts, no placeholder left)', () => {
  const tc = fs.readFileSync(path.join(root, 'TARGET-COLUMNS.csv'), 'utf8').trim().split('\n').length - 1;
  const lm = fs.readFileSync(path.join(root, 'LEGACY-MAP.csv'), 'utf8').trim().split('\n').length - 1;
  const doc = fs.readFileSync(path.join(root, 'CARRIER-FINAL.md'), 'utf8');
  return { pass: tc === 96 && lm === 104 && !/\{\{|undefined/.test(doc), observed: { tc, lm } };
});

// ---------- G: origin matching (Q1) ----------
const lane = { origin_country: 'CN', destination_country: 'US' };
const q = (id, o) => Object.assign({ id }, lane, o || {});
check('G01', 'origin', 'exact origin place quote is used when it exists', () => {
  const r = X.matchOrigin({ origin_country: 'CN', origin_city: 'Shenzhen', destination_country: 'US' }, [q('city', { origin_city: 'Shenzhen' }), q('country')]);
  return { pass: r.state === 'MATCH_ORIGIN_PLACE' && r.chosen === 'city', observed: r };
});
check('G02', 'origin', 'no place quote -> country-level fallback', () => {
  const r = X.matchOrigin({ origin_country: 'CN', origin_city: 'Ningbo', destination_country: 'US' }, [q('city', { origin_city: 'Shenzhen' }), q('country')]);
  return { pass: r.state === 'FALLBACK_COUNTRY' && r.chosen === 'country', observed: r };
});
check('G03', 'origin', 'no place given -> only country-level quotes apply; city quotes ignored', () => {
  const r = X.matchOrigin({ origin_country: 'CN', destination_country: 'US' }, [q('city', { origin_city: 'Shenzhen' }), q('country')]);
  return { pass: r.state === 'MATCH_COUNTRY' && r.chosen === 'country' && !r.candidates.includes('city'), observed: r };
});
check('G04', 'origin', 'two equally specific place quotes -> REVIEW_NEEDED_TIE, no winner (D13)', () => {
  const r = X.matchOrigin({ origin_country: 'CN', origin_city: 'Shenzhen', destination_country: 'US' }, [q('a', { origin_city: 'Shenzhen' }), q('b', { origin_city: 'Shenzhen' })]);
  return { pass: r.state === 'REVIEW_NEEDED_TIE' && r.chosen === undefined && r.candidates.length === 2, observed: r };
});
check('G05', 'origin', 'two country-level quotes on fallback -> REVIEW_NEEDED_TIE', () => {
  const r = X.matchOrigin({ origin_country: 'CN', origin_city: 'Ningbo', destination_country: 'US' }, [q('c1'), q('c2')]);
  return { pass: r.state === 'REVIEW_NEEDED_TIE' && r.chosen === undefined, observed: r };
});
check('G06', 'origin', 'region-only quote (Guangdong) is not treated as Shenzhen nor skipped -> REVIEW_NEEDED_GEO_LEVEL', () => {
  const r = X.matchOrigin({ origin_country: 'CN', origin_city: 'Shenzhen', destination_country: 'US' }, [q('gd', { origin_region: 'Guangdong' }), q('country')]);
  return { pass: r.state === 'REVIEW_NEEDED_GEO_LEVEL' && r.chosen === undefined, observed: r };
});
check('G07', 'origin', 'no substring / fuzzy merge: "Shenzhen City" does not match "Shenzhen"', () => {
  const r = X.matchOrigin({ origin_country: 'CN', origin_city: 'Shenzhen', destination_country: 'US' }, [q('near', { origin_city: 'Shenzhen City' }), q('country')]);
  return { pass: r.state === 'FALLBACK_COUNTRY' && r.chosen === 'country', observed: r };
});
check('G08', 'origin', 'no case folding: "shenzhen" does not match "Shenzhen"', () => {
  const r = X.matchOrigin({ origin_country: 'CN', origin_city: 'Shenzhen', destination_country: 'US' }, [q('lower', { origin_city: 'shenzhen' })]);
  return { pass: r.state === 'NO_MATCH', observed: r };
});
check('G09', 'origin', 'missing origin country on the request -> invalid, nothing chosen', () => {
  const r = X.matchOrigin({ origin_city: 'Shenzhen', destination_country: 'US' }, [q('city', { origin_city: 'Shenzhen' })]);
  return { pass: r.state === 'INVALID_REQUEST_MISSING_ORIGIN_COUNTRY' && !r.chosen, observed: r };
});
check('G10', 'origin', 'quote without origin country is excluded and reported', () => {
  const r = X.matchOrigin({ origin_country: 'CN', destination_country: 'US' }, [{ id: 'nocountry', destination_country: 'US' }, q('country')]);
  return { pass: r.state === 'MATCH_COUNTRY' && r.invalidQuotes.includes('nocountry'), observed: r };
});
check('G11', 'origin', 'service without origin country is invalid; city NULL = country-level service', () => {
  const a = X.checkService({ carrier_id: 'C1', origin_country: '' }), b = X.checkService({ carrier_id: 'C1', origin_country: 'CN' }), c = X.checkService({ carrier_id: 'C1', origin_country: 'CN', origin_city: 'Shenzhen' });
  return { pass: a === 'INVALID_MISSING_ORIGIN_COUNTRY' && b === 'COUNTRY_LEVEL_SERVICE' && c === 'PLACE_LEVEL_SERVICE', observed: [a, b, c] };
});
check('G12', 'origin', 'other origin country never falls back across countries', () => {
  const r = X.matchOrigin({ origin_country: 'TW', origin_city: 'Taipei', destination_country: 'US' }, [q('cnCountry')]);
  return { pass: r.state === 'NO_MATCH', observed: r };
});

// ---------- P: postal codes ----------
check('P01', 'postal', 'leading-zero postal code stays text "01234"', () => {
  const r = X.keepPostal('01234');
  return { pass: r.state === 'KEPT_AS_TEXT' && r.value === '01234' && r.value !== String(Number('01234')), observed: r };
});
check('P02', 'postal', 'numeric postal input is refused (would already have lost the zero)', () => {
  const r = X.keepPostal(1234);
  return { pass: r.state === 'INVALID_NOT_TEXT', observed: r };
});
check('P03', 'postal', 'range comparison is not decided -> REVIEW_NEEDED_POSTAL_RULE (D12)', () => {
  const r = X.postalInRange('01234', '01000', '01999');
  return { pass: r.state === 'REVIEW_NEEDED_POSTAL_RULE', observed: r };
});
check('P04', 'postal', 'single-value condition compares exact text; "1234" is not "01234"', () => {
  const a = X.postalInRange('01234', '01234', '01234'), b = X.postalInRange('1234', '01234', '01234');
  return { pass: a.state === 'EQUAL_SINGLE_VALUE' && b.state === 'NOT_EQUAL_SINGLE_VALUE', observed: [a, b] };
});
check('P05', 'postal', 'blank postal condition -> blank meaning open, not "any"', () => {
  const r = X.postalInRange('01234', '', null);
  return { pass: r.state === 'REVIEW_NEEDED_BLANK_MEANING', observed: r };
});

// ---------- C: currency ----------
check('C01', 'currency', 'new entry with blank currency -> USD default applied and labelled as default', () => {
  const r = X.resolveCurrency({ currency: '' }, 'NEW_ENTRY');
  return { pass: r.state === 'DEFAULT_USD_APPLIED' && r.currency === 'USD', observed: r };
});
check('C02', 'currency', 'explicit non-USD currency is kept, never overwritten by the default', () => {
  const r = X.resolveCurrency({ currency: 'CNY' }, 'NEW_ENTRY');
  return { pass: r.state === 'EXPLICIT' && r.currency === 'CNY', observed: r };
});
check('C03', 'currency', 'legacy row with blank currency is NOT silently set to USD', () => {
  const r = X.resolveCurrency({ currency: null }, 'LEGACY_ROW');
  return { pass: r.state === 'REVIEW_NEEDED_LEGACY_BLANK_CURRENCY' && r.currency === null, observed: r };
});
check('C04', 'currency', 'malformed currency is reported, not corrected', () => {
  const r = X.resolveCurrency({ currency: 'usd' }, 'NEW_ENTRY');
  return { pass: r.state === 'REVIEW_NEEDED_CURRENCY_FORMAT', observed: r };
});

// ---------- F: fees ----------
check('F01', 'fees', 'fuel value present but base/scale undecided -> REVIEW_NEEDED, not computable', () => {
  const r = X.readFees({ fuel_surcharge: 8, customs_fee: 0, doc_fee: 0 });
  return { pass: r.state === 'REVIEW_NEEDED' && !r.computable && r.issues.includes('FUEL_BASE_OPEN') && r.issues.includes('FUEL_PERCENT_SCALE_OPEN') && r.fuelKind === 'PERCENT', observed: r };
});
check('F02', 'fees', 'customs/doc are per shipment ticket; ticket identity open -> REVIEW_NEEDED', () => {
  const r = X.readFees({ fuel_surcharge: 0, customs_fee: 25, doc_fee: 10 });
  return { pass: r.customsPer === 'SHIPMENT_TICKET' && r.docPer === 'SHIPMENT_TICKET' && r.issues.includes('TICKET_IDENTITY_OPEN') && r.state === 'REVIEW_NEEDED', observed: r };
});
check('F03', 'fees', 'all fees explicitly zero -> COMPLETE and computable', () => {
  const r = X.readFees({ fuel_surcharge: 0, customs_fee: 0, doc_fee: 0 });
  return { pass: r.state === 'COMPLETE' && r.computable, observed: r };
});
check('F04', 'fees', 'negative fee -> INVALID', () => {
  const r = X.readFees({ fuel_surcharge: 0, customs_fee: -5, doc_fee: 0 });
  return { pass: r.state === 'INVALID', observed: r };
});

// ---------- Z: zero vs unknown ----------
check('Z01', 'zero-unknown', 'blank fee is UNKNOWN, never 0', () => {
  const r = X.readFees({ fuel_surcharge: null, customs_fee: '', doc_fee: undefined });
  return { pass: r.fuel === 'UNKNOWN' && r.customs === 'UNKNOWN' && r.doc === 'UNKNOWN' && r.state === 'REVIEW_NEEDED' && !r.computable, observed: r };
});
check('Z02', 'zero-unknown', 'lead-time days: 0 is explicit zero, blank is unknown', () => {
  return { pass: X.daysState(0) === 'ZERO_EXPLICIT' && X.daysState(null) === 'UNKNOWN' && X.daysState(3) === 'VALUE', observed: [X.daysState(0), X.daysState(null)] };
});
check('Z03', 'zero-unknown', 'schedule_required NULL documented as unknown, not false', () => {
  const c = col('carrier_services', 'schedule_required');
  return { pass: c.nullable === 'NULL' && /never read as false/.test(c.unit_meaning), observed: c.unit_meaning };
});

// ---------- W: weekly slots ----------
const slots3 = [
  { id: 'SL-TUE', service_id: 'SVC-A', cargo_cutoff_weekday: 2, cargo_cutoff_time: '17:00' },
  { id: 'SL-THU', service_id: 'SVC-A', cargo_cutoff_weekday: 4, cargo_cutoff_time: '17:00' },
  { id: 'SL-SAT', service_id: 'SVC-A', cargo_cutoff_weekday: 6, cargo_cutoff_time: '17:00' },
];
check('W01', 'slots', 'three fixed weekday slots kept raw; weekday label left unresolved (encoding open)', () => {
  const r = X.checkSlots(slots3);
  return { pass: r.state === 'OK_RAW' && r.results.every(x => x.label === null && x.labelReason === 'WEEKDAY_ENCODING_OPEN'), observed: r };
});
check('W02', 'slots', 'duplicate slot (same weekday and cutoff time) -> REVIEW_NEEDED_DUPLICATE_SLOT', () => {
  const r = X.checkSlots(slots3.concat([{ id: 'SL-TUE2', service_id: 'SVC-A', cargo_cutoff_weekday: 2, cargo_cutoff_time: '17:00' }]));
  return { pass: r.state === 'REVIEW_NEEDED_DUPLICATE_SLOT' && r.duplicates.length === 1, observed: r.duplicates };
});
check('W03', 'slots', 'an every-48-hours recurrence is not representable', () => {
  const r = X.checkSlots([{ id: 'SL-48H', service_id: 'SVC-A', recurrence_hours: 48 }]);
  return { pass: r.results[0].state === 'NOT_REPRESENTABLE_INTERVAL' && r.state === 'REVIEW_NEEDED', observed: r };
});
check('W04', 'slots', 'weekday 0 and 7 are both kept raw (meaning depends on the open encoding); 9 is invalid', () => {
  const r = X.checkSlots([{ id: 'a', service_id: 'S', cargo_cutoff_weekday: 0 }, { id: 'b', service_id: 'S', cargo_cutoff_weekday: 7 }, { id: 'c', service_id: 'S', cargo_cutoff_weekday: 9 }]);
  return { pass: r.results[0].state === 'KEPT_RAW' && r.results[1].state === 'KEPT_RAW' && r.results[2].state === 'INVALID_RAW_WEEKDAY', observed: r.results };
});

// ---------- E: the concrete example (no cross product) ----------
const rates2 = [
  { id: 'RC-H1', service_id: 'SVC-A', effective_from: '2026-01-01', effective_to: '2026-06-30' },
  { id: 'RC-H2', service_id: 'SVC-A', effective_from: '2026-07-01', effective_to: '2026-12-31' },
];
check('E01', 'example', 'one service, three slots, two rate periods -> 2 rate rows, not 6', () => {
  return { pass: rates2.length === 2 && slots3.length === 3 && rates2.length !== slots3.length * rates2.length, observed: { slots: slots3.length, rates: rates2.length } };
});
check('E02', 'example', 'every slot resolves the same rate rows through service_id', () => {
  const sets = slots3.map(s => X.costRowsForSlot(s.id, slots3, rates2).join());
  return { pass: sets.every(s => s === 'RC-H1,RC-H2'), observed: sets };
});
check('E03', 'example', 'the two rate periods are separate (no overlap flagged)', () => {
  const r = X.checkPeriods(rates2, x => x.service_id);
  return { pass: r.flagged.length === 0 && r.kept === 2, observed: r };
});

// ---------- D: effective periods ----------
check('D01', 'periods', 'overlapping periods for the same service+condition -> REVIEW_NEEDED_OVERLAP, both kept', () => {
  const rows = [{ id: 'a', k: 'S|kg', effective_from: '2026-01-01', effective_to: '2026-06-30' }, { id: 'b', k: 'S|kg', effective_from: '2026-06-01', effective_to: '2026-12-31' }];
  const r = X.checkPeriods(rows, x => x.k);
  return { pass: r.flagged.length === 1 && r.flagged[0].relation === 'REVIEW_NEEDED_OVERLAP' && r.kept === 2, observed: r };
});
check('D02', 'periods', 'end date equal to next start -> BOUNDARY_NEEDS_DECISION (endpoint inclusion open)', () => {
  const r = X.periodRelation({ effective_from: '2026-01-01', effective_to: '2026-07-01' }, { effective_from: '2026-07-01', effective_to: '2026-12-31' });
  return { pass: r === 'BOUNDARY_NEEDS_DECISION', observed: r };
});
check('D03', 'periods', 'blank end date -> REVIEW_NEEDED_OPEN_END (open-ended vs unknown not decided)', () => {
  const r = X.periodRelation({ effective_from: '2026-01-01', effective_to: null }, { effective_from: '2026-07-01', effective_to: '2026-12-31' });
  return { pass: r === 'REVIEW_NEEDED_OPEN_END', observed: r };
});
check('D04', 'periods', 'different pricing conditions never compared against each other', () => {
  const rows = [{ id: 'a', k: 'S|kg', effective_from: '2026-01-01', effective_to: '2026-12-31' }, { id: 'b', k: 'S|cbm', effective_from: '2026-01-01', effective_to: '2026-12-31' }];
  return { pass: X.checkPeriods(rows, x => x.k).flagged.length === 0, observed: 'separate keys' };
});

// ---------- M: legacy split (O05 / Q4) ----------
check('M01', 'migration', 'legacy service with one origin-city group keeps its service_id; lead time attached', () => {
  const r = X.planSplit({ leadTimes: [{ lead_time_id: 'LT1', service_id: 'S1' }], slots: [{ service_schedule_id: 'SL1', service_id: 'S1', origin_city: 'Shenzhen' }], rates: [{ rate_card_id: 'R1', service_id: 'S1', origin_city: 'Shenzhen' }] });
  return { pass: r.crosswalk[0].kind === 'PRESERVED' && r.services[0].service_id === 'S1' && r.assignments.some(a => a.id === 'LT1' && a.service_id === 'S1') && r.held.length === 0, observed: r };
});
check('M02', 'migration', 'two origin cities -> 1->2 crosswalk; lead time NOT cloned and held; child PKs unchanged', () => {
  const r = X.planSplit({ leadTimes: [{ lead_time_id: 'LT1', service_id: 'S2' }], slots: [{ service_schedule_id: 'SL1', service_id: 'S2', origin_city: 'Shenzhen' }, { service_schedule_id: 'SL2', service_id: 'S2', origin_city: 'Ningbo' }], rates: [{ rate_card_id: 'R1', service_id: 'S2', origin_city: 'Shenzhen' }, { rate_card_id: 'R2', service_id: 'S2', origin_city: 'Ningbo' }] });
  const leadAssigned = r.assignments.filter(a => a.kind === 'lead').length;
  const idsKept = ['SL1', 'SL2', 'R1', 'R2'].every(id => r.assignments.some(a => a.id === id));
  return { pass: r.crosswalk[0].kind === 'ONE_TO_MANY' && r.crosswalk[0].new_service_ids.length === 2 && leadAssigned === 0 && r.held.some(h => h.id === 'LT1' && h.reason === 'HOLD_SPLIT_SERVICE_LEAD_TIME_NOT_CLONED') && idsKept, observed: r };
});
check('M03', 'migration', 'blank origin_city forms its own country-level group, not merged into a city', () => {
  const r = X.planSplit({ leadTimes: [], slots: [], rates: [{ rate_card_id: 'R1', service_id: 'S3', origin_city: '' }, { rate_card_id: 'R2', service_id: 'S3', origin_city: 'Shenzhen' }] });
  const cities = r.services.map(s => s.origin_city).sort();
  return { pass: r.services.length === 2 && cities[0] === 'Shenzhen' && cities.includes(null), observed: cities };
});
check('M04', 'migration', 'near-duplicate city names stay separate groups (no fuzzy merge)', () => {
  const r = X.planSplit({ leadTimes: [], slots: [], rates: [{ rate_card_id: 'R1', service_id: 'S4', origin_city: 'Shenzhen' }, { rate_card_id: 'R2', service_id: 'S4', origin_city: 'Shenzhen City' }] });
  return { pass: r.services.length === 2, observed: r.services };
});
check('M05', 'migration', 'blank service_id rows are held, never matched by route facts', () => {
  const r = X.planSplit({ leadTimes: [{ lead_time_id: 'LT9', service_id: '' }], slots: [], rates: [{ rate_card_id: 'R9', service_id: null, origin_city: 'Shenzhen' }] });
  return { pass: r.held.length === 2 && r.held.every(h => h.reason === 'HOLD_BLANK_SERVICE_ID') && r.assignments.length === 0, observed: r.held };
});
check('M06', 'migration', 'no row is lost: every input row is either assigned or held', () => {
  const input = { leadTimes: [{ lead_time_id: 'L1', service_id: 'A' }, { lead_time_id: 'L2', service_id: 'B' }], slots: [{ service_schedule_id: 'S1', service_id: 'B', origin_city: 'X' }, { service_schedule_id: 'S2', service_id: 'B', origin_city: 'Y' }], rates: [{ rate_card_id: 'R1', service_id: 'A', origin_city: '' }, { rate_card_id: 'R2', service_id: '', origin_city: 'X' }] };
  const r = X.planSplit(input);
  const total = input.leadTimes.length + input.slots.length + input.rates.length;
  return { pass: r.assignments.length + r.held.length === total, observed: { assigned: r.assignments.length, held: r.held.length, total } };
});

return results;
}
module.exports = { suite };
if (require.main !== module) return;
const label = process.argv[2] || 'dev';
if (!/^[a-z0-9-]{1,24}$/.test(label)) throw Error('BAD_LABEL');
const results = suite(require('../design/match.cjs'), require('../design/model.cjs'));
const passed = results.filter(r => r.pass).length;
const byGroup = results.reduce((a, r) => { a[r.group] = a[r.group] || { total: 0, passed: 0 }; a[r.group].total++; if (r.pass) a[r.group].passed++; return a; }, {});
const out = { label, total: results.length, passed, failed: results.length - passed, byGroup, guardEvents: globalThis.__KM_OFFLINE_IO_EVENTS().length, results };
fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'evidence/checks-' + label + '.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ label, total: out.total, passed, failed: out.failed, byGroup, guardEvents: out.guardEvents }));
results.filter(r => !r.pass).forEach(r => console.log('FAIL', r.id, r.what, JSON.stringify(r.observed)));
if (out.failed) process.exitCode = 1;
