'use strict';
// Pure classification functions for the Carrier candidate. Synthetic use only.
// They never pick a winner where the Owner has not decided the rule: those cases return REVIEW_* states.
// No I/O, no dates from the clock, no real quote calculation.

const blank = v => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const same = (a, b) => !blank(a) && !blank(b) && a === b; // exact value equality only: no case folding, no substring, no fuzzy match

// ---- origin matching (Q1) ----
// request: { origin_country, origin_city?, destination_country }
// quotes:  [{ id, origin_country, origin_region?, origin_city?, destination_country }]  (service-level origin facts)
function matchOrigin(request, quotes) {
  if (blank(request.origin_country)) return { state: 'INVALID_REQUEST_MISSING_ORIGIN_COUNTRY', candidates: [] };
  const invalid = quotes.filter(q => blank(q.origin_country)).map(q => q.id);
  const lane = quotes.filter(q => same(q.origin_country, request.origin_country) && same(q.destination_country, request.destination_country));
  const countryTier = lane.filter(q => blank(q.origin_city) && blank(q.origin_region));
  const regionOnly = lane.filter(q => blank(q.origin_city) && !blank(q.origin_region));
  const out = (state, cands, extra) => Object.assign({ state, candidates: cands.map(q => q.id), invalidQuotes: invalid }, extra || {});
  if (!blank(request.origin_city)) {
    const cityTier = lane.filter(q => same(q.origin_city, request.origin_city));
    if (cityTier.length === 1) return out('MATCH_ORIGIN_PLACE', cityTier, { chosen: cityTier[0].id });
    if (cityTier.length > 1) return out('REVIEW_NEEDED_TIE', cityTier); // D13: equal specificity, no winner
    // No exact place quote. A region-level quote may or may not cover the place: the system holds no
    // geography containment source, and region is not an approved fallback tier.
    if (regionOnly.length) return out('REVIEW_NEEDED_GEO_LEVEL', regionOnly.concat(countryTier));
  }
  if (countryTier.length === 1) return out(blank(request.origin_city) ? 'MATCH_COUNTRY' : 'FALLBACK_COUNTRY', countryTier, { chosen: countryTier[0].id });
  if (countryTier.length > 1) return out('REVIEW_NEEDED_TIE', countryTier);
  if (blank(request.origin_city) && regionOnly.length) return out('REVIEW_NEEDED_GEO_LEVEL', regionOnly);
  return out('NO_MATCH', []);
}

// ---- postal values (D12) ----
function keepPostal(v) { // stored as text exactly; never cast to a number
  if (blank(v)) return { state: 'BLANK_MEANING_OPEN', value: null };
  if (typeof v !== 'string') return { state: 'INVALID_NOT_TEXT', value: null };
  return { state: 'KEPT_AS_TEXT', value: v };
}
function postalInRange(code, start, end) {
  const a = keepPostal(code), s = keepPostal(start), e = keepPostal(end);
  if (a.state !== 'KEPT_AS_TEXT') return { state: 'REVIEW_NEEDED_REQUEST_POSTAL' };
  if (s.state === 'BLANK_MEANING_OPEN' && e.state === 'BLANK_MEANING_OPEN') return { state: 'REVIEW_NEEDED_BLANK_MEANING' }; // any vs not filled: open
  if (s.state === 'KEPT_AS_TEXT' && e.state === 'KEPT_AS_TEXT' && s.value === e.value) return { state: a.value === s.value ? 'EQUAL_SINGLE_VALUE' : 'NOT_EQUAL_SINGLE_VALUE' };
  return { state: 'REVIEW_NEEDED_POSTAL_RULE' }; // range comparison rule (length, letters, country formats) not decided
}

// ---- currency (Q2) ----
function resolveCurrency(row, origin) { // origin: 'NEW_ENTRY' | 'LEGACY_ROW'
  if (!blank(row.currency)) {
    if (!/^[A-Z]{3}$/.test(row.currency)) return { state: 'REVIEW_NEEDED_CURRENCY_FORMAT', currency: null };
    return { state: 'EXPLICIT', currency: row.currency };
  }
  if (origin === 'NEW_ENTRY') return { state: 'DEFAULT_USD_APPLIED', currency: 'USD' };
  return { state: 'REVIEW_NEEDED_LEGACY_BLANK_CURRENCY', currency: null }; // Owner default is not silently written into old rows
}

// ---- fees (Q2) ----
function amountState(v) {
  if (blank(v)) return 'UNKNOWN';
  if (typeof v !== 'number' || !isFinite(v)) return 'INVALID';
  if (v < 0) return 'INVALID';
  return v === 0 ? 'ZERO_EXPLICIT' : 'VALUE';
}
function readFees(row) {
  const fuel = amountState(row.fuel_surcharge), customs = amountState(row.customs_fee), doc = amountState(row.doc_fee);
  const issues = [];
  if (fuel === 'VALUE') issues.push('FUEL_PERCENT_SCALE_OPEN', 'FUEL_BASE_OPEN');
  if (customs === 'VALUE' || doc === 'VALUE') issues.push('TICKET_IDENTITY_OPEN');
  [['fuel_surcharge', fuel], ['customs_fee', customs], ['doc_fee', doc]].forEach(([k, s]) => { if (s === 'UNKNOWN') issues.push(k.toUpperCase() + '_UNKNOWN'); if (s === 'INVALID') issues.push(k.toUpperCase() + '_INVALID'); });
  const any = s => issues.some(i => i.endsWith(s));
  return {
    fuel, customs, doc,
    fuelKind: fuel === 'VALUE' || fuel === 'ZERO_EXPLICIT' ? 'PERCENT' : null,
    customsPer: customs === 'VALUE' || customs === 'ZERO_EXPLICIT' ? 'SHIPMENT_TICKET' : null,
    docPer: doc === 'VALUE' || doc === 'ZERO_EXPLICIT' ? 'SHIPMENT_TICKET' : null,
    computable: issues.length === 0,
    state: any('_INVALID') ? 'INVALID' : (issues.length ? 'REVIEW_NEEDED' : 'COMPLETE'),
    issues,
  };
}

// ---- lead-time days: zero vs unknown ----
function daysState(v) { return amountState(v); }

// ---- weekly slots (O03, Q3 encoding open) ----
function checkSlots(slots) {
  const results = slots.map(s => {
    const w = s.cargo_cutoff_weekday;
    if (s.recurrence_hours !== undefined) return { id: s.id, state: 'NOT_REPRESENTABLE_INTERVAL' }; // fixed weekdays only
    if (blank(w)) return { id: s.id, state: 'WEEKDAY_UNKNOWN' };
    if (!Number.isInteger(w) || w < 0 || w > 7) return { id: s.id, state: 'INVALID_RAW_WEEKDAY' };
    return { id: s.id, state: 'KEPT_RAW', raw: w, label: null, labelReason: 'WEEKDAY_ENCODING_OPEN' };
  });
  const dup = [];
  for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
    const a = slots[i], b = slots[j];
    if (a.service_id === b.service_id && !blank(a.cargo_cutoff_weekday) && a.cargo_cutoff_weekday === b.cargo_cutoff_weekday && a.cargo_cutoff_time === b.cargo_cutoff_time) dup.push([a.id, b.id]);
  }
  return { results, duplicates: dup, state: dup.length ? 'REVIEW_NEEDED_DUPLICATE_SLOT' : (results.every(r => r.state === 'KEPT_RAW') ? 'OK_RAW' : 'REVIEW_NEEDED') };
}

// ---- effective periods (endpoint inclusion open) ----
// ISO yyyy-mm-dd strings compare correctly as text.
function periodRelation(a, b) {
  if (blank(a.effective_from) || blank(b.effective_from)) return 'REVIEW_NEEDED_MISSING_START';
  if (blank(a.effective_to) || blank(b.effective_to)) {
    // NULL end: open-ended or unknown is not decided
    return 'REVIEW_NEEDED_OPEN_END';
  }
  const [x, y] = a.effective_from <= b.effective_from ? [a, b] : [b, a];
  if (x.effective_to < y.effective_from) return 'SEPARATE';
  if (x.effective_to === y.effective_from) return 'BOUNDARY_NEEDS_DECISION';
  return 'REVIEW_NEEDED_OVERLAP';
}
function checkPeriods(rows, keyFn) {
  const out = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    if (keyFn(rows[i]) !== keyFn(rows[j])) continue;
    const rel = periodRelation(rows[i], rows[j]);
    if (rel !== 'SEPARATE') out.push({ pair: [rows[i].id, rows[j].id], relation: rel });
  }
  return { flagged: out, kept: rows.length };
}

// ---- service identity (Q1 country required) ----
function checkService(s) {
  if (blank(s.origin_country)) return 'INVALID_MISSING_ORIGIN_COUNTRY';
  if (blank(s.carrier_id)) return 'INVALID_MISSING_CARRIER';
  return blank(s.origin_city) ? 'COUNTRY_LEVEL_SERVICE' : 'PLACE_LEVEL_SERVICE';
}

// ---- legacy service split plan (O05, Q4; no guessed matching, no cloning, no deletion) ----
// legacy: { leadTimes:[{lead_time_id, service_id}], slots:[{service_schedule_id, service_id, origin_city}], rates:[{rate_card_id, service_id, origin_city}] }
function planSplit(legacy) {
  const byService = new Map(), held = [];
  const add = (kind, row, idKey, city, hasCityColumn) => {
    if (blank(row.service_id)) { held.push({ kind, id: row[idKey], reason: 'HOLD_BLANK_SERVICE_ID' }); return; }
    if (!byService.has(row.service_id)) byService.set(row.service_id, { groups: new Map(), leads: [] });
    const e = byService.get(row.service_id);
    if (!hasCityColumn) { e.leads.push(row[idKey]); return; }
    const g = blank(city) ? '' : city; // blank = country-level group (Q1); exact values otherwise
    if (!e.groups.has(g)) e.groups.set(g, []);
    e.groups.get(g).push({ kind, id: row[idKey] });
  };
  legacy.slots.forEach(r => add('slot', r, 'service_schedule_id', r.origin_city, true));
  legacy.rates.forEach(r => add('rate', r, 'rate_card_id', r.origin_city, true));
  legacy.leadTimes.forEach(r => add('lead', r, 'lead_time_id', null, false));
  const services = [], crosswalk = [], assignments = [];
  for (const [sid, e] of byService) {
    const keys = [...e.groups.keys()].sort();
    if (keys.length <= 1) {
      const city = keys.length ? keys[0] : null;
      services.push({ service_id: sid, origin_city: city === '' ? null : city, legacy_service_id: sid, preserved: true });
      crosswalk.push({ legacy_service_id: sid, new_service_ids: [sid], kind: 'PRESERVED' });
      (e.groups.get(keys[0]) || []).forEach(m => assignments.push({ kind: m.kind, id: m.id, service_id: sid }));
      e.leads.forEach(id => assignments.push({ kind: 'lead', id, service_id: sid }));
      continue;
    }
    const ids = keys.map((k, i) => sid + '~' + (i + 1)); // proposed deterministic format; final format is an engineering decision
    keys.forEach((k, i) => {
      services.push({ service_id: ids[i], origin_city: k === '' ? null : k, legacy_service_id: sid, preserved: false });
      e.groups.get(k).forEach(m => assignments.push({ kind: m.kind, id: m.id, service_id: ids[i] }));
    });
    crosswalk.push({ legacy_service_id: sid, new_service_ids: ids, kind: 'ONE_TO_MANY' });
    e.leads.forEach(id => held.push({ kind: 'lead', id, reason: 'HOLD_SPLIT_SERVICE_LEAD_TIME_NOT_CLONED' }));
  }
  return { services, crosswalk, assignments, held };
}

// ---- the "no cross product" example ----
function costRowsForSlot(slotId, slots, rates) {
  const s = slots.find(x => x.id === slotId);
  return rates.filter(r => r.service_id === s.service_id).map(r => r.id);
}

module.exports = { blank, same, matchOrigin, keepPostal, postalInRange, resolveCurrency, readFees, daysState, checkSlots, periodRelation, checkPeriods, checkService, planSplit, costRowsForSlot };
