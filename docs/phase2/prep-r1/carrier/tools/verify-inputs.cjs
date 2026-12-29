'use strict';
// Cross-checks design/model.cjs against the pinned, LOCAL-ONLY kickoff inputs (never committed).
// Reads only the two named CSVs and OWNER-DECISIONS.md, verifies their SHA256 pins first, writes evidence/inputs-verify.json.
// Usage: node --require <no-io-guard> tools/verify-inputs.cjs <kickoff-package-dir>
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const kick = path.resolve(process.argv[2] || '');
const PINS = {
  'inputs/claude-2/LEGACY-DISPOSITION.csv': 'c955782ba18d7d4445cf5ea7132efad7e74cb104c4ea17c84fb9d2d988b9297d',
  'inputs/claude-2/FINAL-COLUMNS.csv': '94a7bef1ae1cdccfa3cc9c1b2901e59eb3217ee26e581e95b0c9e4e17922d0d7',
  'OWNER-DECISIONS.md': '6be38dd637e3cbd75eb4cf4c4600e90c09480326050bc0d6ae4b146804f4a813',
};
const bytes = {};
for (const [rel, sha] of Object.entries(PINS)) {
  const b = fs.readFileSync(path.join(kick, rel));
  const h = crypto.createHash('sha256').update(b).digest('hex');
  if (h !== sha) throw Error('PIN_MISMATCH ' + rel);
  bytes[rel] = b;
}
function parse(t) { // structural CSV parser (quoted fields, doubled quotes, CRLF)
  const rows = []; let r = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { r.push(f); f = ''; }
    else if (ch === '\n') { r.push(f.replace(/\r$/, '')); rows.push(r); r = []; f = ''; } else f += ch; }
  if (f || r.length) { r.push(f); rows.push(r); }
  return rows;
}
const text = rel => bytes[rel].toString('utf8').replace(/^\uFEFF/, '');
const M = require('../design/model.cjs');

// 1. legacy headers
const L = parse(text('inputs/claude-2/LEGACY-DISPOSITION.csv')); const lh = L[0];
const ix = n => lh.indexOf(n);
const inLegacy = {};
for (const r of L.slice(1)) if (r[ix('source_version')] === 'OWNER_CARRIER') (inLegacy[r[ix('source_table')]] = inLegacy[r[ix('source_table')]] || []).push([Number(r[ix('seq')]), r[ix('source_column')]]);
const legacyDiff = {};
let legacyEqual = true;
for (const [t, mine] of Object.entries(M.LEGACY_HEADERS)) {
  const theirs = (inLegacy[t] || []).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const eq = JSON.stringify(theirs) === JSON.stringify(mine);
  if (!eq) legacyEqual = false;
  legacyDiff[t] = { input: theirs.length, model: mine.length, sameOrderAndNames: eq };
}
const extraLegacyTables = Object.keys(inLegacy).filter(t => !M.LEGACY_HEADERS[t]);

// 2. target columns vs claude-2 Carrier candidate
const F = parse(text('inputs/claude-2/FINAL-COLUMNS.csv')); const fh = F[0];
const fi = n => fh.indexOf(n);
const prior = {};
for (const r of F.slice(1)) if (r[fi('domain')] === 'CARRIER') (prior[r[fi('target_table')]] = prior[r[fi('target_table')]] || []).push(r[fi('column')]);
const targetDiff = {};
for (const t of M.TABLES) {
  const mine = t.columns.map(c => c.column), theirs = prior[t.table] || [];
  targetDiff[t.table] = { claude2: theirs.length, candidate: mine.length, removed: theirs.filter(x => !mine.includes(x)), added: mine.filter(x => !theirs.includes(x)) };
}

// 3. Owner decision ids present in the pinned decisions file (presence only, no interpretation)
const od = text('OWNER-DECISIONS.md');
const decisionIds = ['Q1', 'Q2', 'Q3', 'Q4', 'Q12', 'D15'].map(id => ({ id, present: new RegExp('\\b' + id + '\\b').test(od) }));

const out = { pinsVerified: Object.keys(PINS).length, legacyEqual, legacyDiff, extraLegacyTables, targetDiff, decisionIds, guardEvents: globalThis.__KM_OFFLINE_IO_EVENTS().length };
fs.writeFileSync(path.join(root, 'evidence/inputs-verify.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
if (!legacyEqual || extraLegacyTables.length) process.exitCode = 1;
