'use strict';
// Mutation controls: prove the synthetic checks can fail. Each mutant changes design/match.cjs or design/model.cjs
// IN MEMORY only (files on disk are never modified) and must make the named checks fail.
// Usage: node --require <no-io-guard> tests/mutants.cjs <label>
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const label = process.argv[2] || 'dev';
if (!/^[a-z0-9-]{1,24}$/.test(label)) throw Error('BAD_LABEL');
const { suite } = require('./carrier-checks.cjs');
const SRC = { match: fs.readFileSync(path.join(root, 'design/match.cjs'), 'utf8'), model: fs.readFileSync(path.join(root, 'design/model.cjs'), 'utf8') };
const load = text => { const m = { exports: {} }; new Function('module', 'exports', 'require', text)(m, m.exports, require); return m.exports; };

const MUTANTS = [
  ['case-folding', 'match', 'const same = (a, b) => !blank(a) && !blank(b) && a === b;', 'const same = (a, b) => !blank(a) && !blank(b) && String(a).toLowerCase() === String(b).toLowerCase();', ['G08']],
  ['tie-picks-first', 'match', "if (cityTier.length > 1) return out('REVIEW_NEEDED_TIE', cityTier);", "if (cityTier.length > 1) return out('MATCH_ORIGIN_PLACE', cityTier, { chosen: cityTier[0].id });", ['G04']],
  ['substring-match', 'match', 'const cityTier = lane.filter(q => same(q.origin_city, request.origin_city));', 'const cityTier = lane.filter(q => !blank(q.origin_city) && q.origin_city.includes(request.origin_city));', ['G07']],
  ['region-skipped', 'match', "if (regionOnly.length) return out('REVIEW_NEEDED_GEO_LEVEL', regionOnly.concat(countryTier));", '', ['G06']],
  ['legacy-currency-usd', 'match', "return { state: 'REVIEW_NEEDED_LEGACY_BLANK_CURRENCY', currency: null };", "return { state: 'DEFAULT_USD_APPLIED', currency: 'USD' };", ['C03']],
  ['blank-fee-is-zero', 'match', "if (blank(v)) return 'UNKNOWN';", "if (blank(v)) return 'ZERO_EXPLICIT';", ['Z01', 'Z02']],
  ['fuel-base-assumed', 'match', "if (fuel === 'VALUE') issues.push('FUEL_PERCENT_SCALE_OPEN', 'FUEL_BASE_OPEN');", '', ['F01']],
  ['postal-cast-number', 'match', "return { state: 'KEPT_AS_TEXT', value: v };", "return { state: 'KEPT_AS_TEXT', value: String(Number(v)) };", ['P01']],
  ['postal-range-lexical', 'match', "return { state: 'REVIEW_NEEDED_POSTAL_RULE' }; // range", "return { state: a.value >= s.value && a.value <= e.value ? 'IN_RANGE' : 'OUT' }; // range", ['P03']],
  ['interval-allowed', 'match', "if (s.recurrence_hours !== undefined) return { id: s.id, state: 'NOT_REPRESENTABLE_INTERVAL' }; // fixed weekdays only", '', ['W03']],
  ['boundary-as-separate', 'match', 'if (x.effective_to < y.effective_from) return \'SEPARATE\';', 'if (x.effective_to <= y.effective_from) return \'SEPARATE\';', ['D02']],
  ['lead-time-cloned', 'match', "e.leads.forEach(id => held.push({ kind: 'lead', id, reason: 'HOLD_SPLIT_SERVICE_LEAD_TIME_NOT_CLONED' }));", "e.leads.forEach(id => ids.forEach(nid => assignments.push({ kind: 'lead', id, service_id: nid })));", ['M02']],
  ['fuzzy-group', 'match', "const g = blank(city) ? '' : city;", "const g = blank(city) ? '' : city.replace(/ City$/, '');", ['M04']],
  ['d15-approved', 'model', "c('is_active', 'boolean', 'NOT NULL (if approved)', { meaning: 'service can be chosen for new work', disp: 'NEW_PROPOSED', cs: 'PENDING_D15'", "c('is_active', 'boolean', 'NOT NULL (if approved)', { meaning: 'service can be chosen for new work', disp: 'NEW_PROPOSED', cs: 'OWNER_DIRECTION'", ['S05']],
  ['rate-origin-city-back', 'model', "      c('destination_city', 'text', 'NULL', { key: 'pricing condition'", "      c('origin_city', 'text', 'NULL', {}),\n      c('destination_city', 'text', 'NULL', { key: 'pricing condition'", ['S02', 'S07']],
  ['weekday-check-applied', 'model', "c('cargo_cutoff_weekday', 'smallint', 'NULL', { meaning:", "c('cargo_cutoff_weekday', 'smallint', 'NULL', { key: 'CHECK 1-7', meaning:", ['S11']],
];

const rows = [];
for (const [name, file, find, repl, expect] of MUTANTS) {
  const text = SRC[file];
  const n = text.split(find).length - 1;
  if (n !== 1) { rows.push({ name, killed: false, error: 'ANCHOR_COUNT_' + n }); continue; }
  const mutated = text.replace(find, () => repl);
  let res;
  try {
    const X = file === 'match' ? load(mutated) : load(SRC.match);
    const M = file === 'model' ? load(mutated) : load(SRC.model);
    res = suite(X, M);
  } catch (e) { rows.push({ name, killed: false, error: 'THREW ' + e.message }); continue; }
  const failed = res.filter(r => !r.pass).map(r => r.id);
  const killed = expect.every(id => failed.includes(id));
  rows.push({ name, file, expected: expect, failed, killed });
}
// control: unmutated sources must pass everything
const control = suite(load(SRC.match), load(SRC.model));
const controlPass = control.every(r => r.pass);
const killed = rows.filter(r => r.killed).length;
const out = { label, mutants: rows.length, killed, survived: rows.length - killed, controlPass, controlTotal: control.length, guardEvents: globalThis.__KM_OFFLINE_IO_EVENTS().length, rows };
fs.writeFileSync(path.join(root, 'evidence/mutants-' + label + '.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ label, mutants: out.mutants, killed, survived: out.survived, controlPass, guardEvents: out.guardEvents }));
rows.filter(r => !r.killed).forEach(r => console.log('SURVIVED', r.name, r.error || JSON.stringify(r.failed)));
if (out.survived || !controlPass) process.exitCode = 1;
