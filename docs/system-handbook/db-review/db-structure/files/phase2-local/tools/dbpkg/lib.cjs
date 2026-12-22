'use strict';
// dbpkg shared library (lane LD, round l, 2026-12-21). DB-only engineer reproduction pack: CANDIDATE ONLY, NOT SHARED (僅候選、未外傳).
//
// Used by build.cjs (closure + pack), verify.cjs (read back + refuse) and pack_runner.cjs (run suites FROM a pack).
// No directory walk of any source tree: the closure starts at NAMED entry files, follows literal require / import specifiers,
// and adds NAMED assets (files the suites open by a computed path) or DIR_READ sets (a directory a suite lists at run time),
// both resolved ONLY against the rows of the input manifest. A file outside the manifest, or whose bytes differ from it, is
// refused. A restricted / excluded NAME is refused by its name alone; such a file is never opened, hashed or copied.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { builtinModules } = require('node:module');

const TOOL_ID = 'km-dbpkg';
const TOOL_VERSION = '1.0.0-candidate';
const LABEL_ZH = '僅候選、未外傳';
const PACK_TOP = ['PACK-MANIFEST.csv', 'README-zh.md', 'VERSION.json', 'files'];
const PACK_HEADER = 'path,sha256,bytes,why';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// round m (MC2): the suite list (ids, files, ports, fixed args) is not covered by any file hash of its own; its digest is
// printed in README-zh.md (which VERSION.json hashes) and re-checked by verify.cjs, so a hand edit of the suites is caught.
const suitesDigest = (suites) => sha256(Buffer.from(JSON.stringify(suites), 'utf8'));

// ------------------------------------------------------------------------------------------------ CSV
function parseCsvText(text) {
  const rows = []; let row = []; let f = ''; let q = false; let i = 0;
  const s = String(text).replace(/^\uFEFF/, '');
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\r') { /* CRLF tolerated */ }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (q) throw new Error('CSV_UNTERMINATED_QUOTE');
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}
const csvEsc = (v) => '"' + String(v).replace(/"/g, '""') + '"';

// ------------------------------------------------------------------------------------------------ path rules
// A manifest / pack path is a forward-slash relative path. Anything that could leave the root or alias a file is refused.
const WIN_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
function relPathProblem(p) {
  if (typeof p !== 'string' || p === '') return 'PATH_EMPTY';
  if (/[\u0000-\u001f]/.test(p)) return 'PATH_CONTROL_CHAR';
  if (p.indexOf('\\') >= 0) return 'PATH_BACKSLASH';
  if (p[0] === '/' || /^[A-Za-z]:/.test(p) || /^\/\//.test(p)) return 'PATH_ABSOLUTE';
  if (p.indexOf(':') >= 0) return 'PATH_COLON';
  const seg = p.split('/');
  for (const s of seg) {
    if (s === '') return 'PATH_EMPTY_SEGMENT';
    if (s === '..') return 'PATH_DOTDOT';
    if (s === '.') return 'PATH_DOT_SEGMENT';
    if (/[ .]$/.test(s)) return 'PATH_TRAILING_DOT_OR_SPACE';
    if (WIN_DEVICE.test(s)) return 'PATH_DEVICE_NAME';
    if (/[<>"|?*]/.test(s)) return 'PATH_WILDCARD_CHAR';
  }
  return null;
}

// ------------------------------------------------------------------------------------------------ name rules
// Checked on the NAME only. Patterns are assembled from pieces so that no restricted file name appears as one token here.
const DOT = '\\.';
const NAME_RULES = [
  { code: 'NODE_MODULES', re: /(^|\/)node_modules(\/|$)/i },
  { code: 'LOG', re: /(^|\/)(logs?|private-logs?)(\/|$)|\.log$/i },
  { code: 'RESTRICTED_GS', re: new RegExp('(^|/)(0' + '0_|6' + '6_|8' + '4_|9' + '3_)[^/]*$') },
  { code: 'RESTRICTED_CONFIG', re: new RegExp('(^|/)(apps' + 'script' + DOT + 'json|production-' + 'config' + DOT + 'js|production-' + 'guard' + DOT + 'js)$', 'i') },
  { code: 'GS_SOURCE', re: new RegExp(DOT + 'gs$', 'i') },
  { code: 'SPREADSHEET', re: new RegExp(DOT + '(xlsx|xlsm|xls|xltx|xlsb|ods)$', 'i') },
  { code: 'ENV_FILE', re: new RegExp('(^|/)' + DOT + 'en' + 'v([./_-][^/]*)?$', 'i') },
  { code: 'CREDENTIAL_LIKE', re: new RegExp('(^|/)(credentials?|secrets?|tokens?|' + DOT + 'npmrc|' + DOT + 'pgpass|pgpass' + DOT + 'conf|id_rsa[^/]*)([./_-][^/]*)?$|' + DOT + '(pem|key|pfx|p12|kdbx)$', 'i') },
  { code: 'BROWSER_PROFILE', re: /(^|\/)(user data|chrome-profile[^/]*|browser-profile[^/]*|cookies|login data)(\/|$)/i },
  { code: 'TEST_DATA_FOLDER', re: /(^|\/)(test[-_]?data|real[-_]?data|data[-_]?dump|dumps?|pg-test|pgdata)(\/|$)/i },
  { code: 'BACKUP_OR_SUPERSEDED', re: /\.(orig|bak)$|\.superseded-/i },
  { code: 'DOT_FILE', re: /(^|\/)\.[^/]*$/ },
  { code: 'TYPESCRIPT_INSTALL', re: /^phase2-local\/tools\/typescript\// }
];
function nameRule(p) { for (const r of NAME_RULES) if (r.re.test(p)) return r.code; return null; }

// ------------------------------------------------------------------------------------------------ source scanning
/** Tokenizes JS / TS source: comments removed; every quoted string literal replaced by the placeholder '#<n>' (its text kept in
 * strs[n]); template literals replaced by an empty template. Keywords inside strings can therefore never match an import
 * pattern. Regex literals are not modelled (a missed import then shows up as a refusal or a run failure, never a silent pass). */
function tokenize(src) {
  let code = ''; const strs = []; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i]; const d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; code += ' '; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; let s = ''; i++;
      while (i < n && src[i] !== q) { if (src[i] === '\\') { s += src[i + 1] || ''; i += 2; continue; } if (q !== '`' && src[i] === '\n') break; s += src[i]; i++; }
      i++;
      if (q === '`') code += '``'; else { code += "'#" + strs.length + "'"; strs.push(s); }
      continue;
    }
    code += c; i++;
  }
  return { code, strs };
}
function stripComments(src) { const t = tokenize(src); return t.code.replace(/'#(\d+)'/g, (m, k) => JSON.stringify(t.strs[Number(k)])); }
const PH = "'#(\\d+)'";
const SPEC_RES = [
  { re: new RegExp('\\brequire\\s*\\(\\s*' + PH + '\\s*\\)', 'g'), kind: 'require' },
  { re: new RegExp('\\bimport\\s+type\\s+[^;\'"]*?\\bfrom\\s*' + PH, 'g'), kind: 'import-type' },
  { re: new RegExp('\\bexport\\s+type\\s+[^;\'"]*?\\bfrom\\s*' + PH, 'g'), kind: 'import-type' },
  { re: new RegExp('\\bimport\\s+(?!type\\b)[^;\'"()]*?\\bfrom\\s*' + PH, 'g'), kind: 'import' },
  { re: new RegExp('\\bexport\\s+(?!type\\b)[^;\'"()]*?\\bfrom\\s*' + PH, 'g'), kind: 'import' },
  { re: new RegExp('\\bimport\\s*' + PH, 'g'), kind: 'import' },
  { re: new RegExp('\\bimport\\s*\\(\\s*' + PH + '\\s*\\)', 'g'), kind: 'dynamic-import' }
];
function scanSpecifiers(src) {
  const t = tokenize(src); const seen = new Set(); const out = [];
  for (const { re, kind } of SPEC_RES) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(t.code))) { const spec = t.strs[Number(m[1])]; const k = kind + ' ' + spec; if (!seen.has(k)) { seen.add(k); out.push({ spec, kind }); } }
  }
  return out;
}
/** String literals that look like a file name a suite might open by a computed path (informational audit only). */
function scanFileLiterals(src) {
  const out = new Set();
  for (const s of tokenize(src).strs) if (/^[A-Za-z0-9_./-]+\.(?:ts|cjs|mjs|js|sql|json)$/.test(s)) out.add(s);
  return [...out];
}
const BUILTINS = new Set(builtinModules.concat(builtinModules.map((b) => 'node:' + b)));
function isBuiltin(spec) { return BUILTINS.has(spec) || /^node:/.test(spec); }
const SCAN_EXT = /\.(cjs|mjs|js|ts|mts|cts)$/;

// ------------------------------------------------------------------------------------------------ reparse / alias checks
function samePathWin(a, b) { return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b; }
/** Every component from root (exclusive) to abs (inclusive) must be a plain dir / file (no symlink, no junction) and the
 * real path must equal the lexical path. Returns null or a problem code. */
function reparseProblem(rootAbs, abs) {
  const rel = path.relative(rootAbs, abs);
  if (rel === '' ) return null;
  if (rel.startsWith('..') || path.isAbsolute(rel)) return 'OUTSIDE_ROOT';
  let cur = rootAbs;
  for (const part of rel.split(path.sep)) {
    cur = path.join(cur, part);
    let st; try { st = fs.lstatSync(cur); } catch (e) { return e.code === 'ENOENT' ? 'MISSING' : 'LSTAT_' + e.code; }
    if (st.isSymbolicLink()) return 'REPARSE_POINT';
  }
  let real; try { real = fs.realpathSync(abs); } catch (e) { return 'REALPATH_' + e.code; }
  let rootReal; try { rootReal = fs.realpathSync(rootAbs); } catch (e) { return 'ROOT_REALPATH_' + e.code; }
  if (!samePathWin(path.relative(rootReal, real), rel)) return 'REPARSE_POINT';
  return null;
}

// ------------------------------------------------------------------------------------------------ profiles
// Paths are relative to the Local Server worktree root (the manifest's root). `slot` = the port range the suite itself
// accepts (its own guard); `null` = any port 49152..65535 (launcher rule). Assets / dirReads are what the suite opens by a
// computed path; they are NAMED here (reviewable) and resolved against the manifest only.
const PL = 'phase2-local/';
const LAUNCHER = PL + 'tools/pg/pg-disposable.cjs';
const MIG_DIRS = [{ dir: PL + 'db/migrations', re: '^\\d{4}_[a-z0-9_]+\\.(up|down)\\.sql$' }, { dir: PL + 'persist/migrations', re: '^\\d{4}_[a-z0-9_]+\\.(up|down)\\.sql$' }];
const C_T00_T90 = [PL + 'db/tests/t00_helpers.sql', PL + 'db/tests/t90_after_full_down.sql'];
const PACK_TOOLS = [PL + 'tools/dbpkg/lib.cjs', PL + 'tools/dbpkg/verify.cjs', PL + 'tools/dbpkg/pack_runner.cjs'];
const GS_NOT_RUN = [
  { id: 'C1', reason: 'GS_PIN_SOURCE_NOT_IN_PACK', note: 'portable checksum vs GS pin dc5d7afd: needs the pinned GS text + allow-list, not part of any dbpkg profile' },
  { id: 'C2', reason: 'GS_PIN_SOURCE_NOT_IN_PACK', note: 'preview port vs GS pin' },
  { id: 'C3', reason: 'GS_PIN_SOURCE_NOT_IN_PACK', note: 'identity / join / template port vs GS pin' },
  { id: 'D5', reason: 'GS_PIN_SOURCE_NOT_IN_PACK', note: 'TS ext_pin_parity vs GS pin unit text' },
  { id: 'P9', reason: 'GS_PIN_SOURCE_NOT_IN_PACK', note: 'ship_replay small GS parity (gs_source.cjs at the pin)' },
  { id: 'P9Z', reason: 'GS_PIN_SOURCE_NOT_IN_PACK', note: 'P9 on the Chinese root' }
];
const OTHER_NOT_RUN = [
  { id: 'T1-T7', reason: 'TOOL_NOT_IN_PACK', note: 'tsc typecheck: the TypeScript compiler is never copied; install it only from the approved lock (see README), else UNRUN' },
  { id: 'M1-M4', reason: 'ENGINEER_OWNED', note: 'manual engineer items; this pack never fills them in' }
];
const PROFILES = {
  'db-structure': {
    purpose: 'SQL structure: every migration up / down / re-up on a disposable synthetic DB, C fixtures + t01-t07, catalog vs static coverage, 0032 / 0033 planning gates. No GS pin needed.',
    suites: [
      { id: 'PK1', file: PL + 'tools/dbpkg/mig_cycle.cjs', kind: 'pg-e', slot: [56060, 56079], defaultPort: 56060, fixedArgs: ['--expect-tables', '79', '--expect-views', '138'], assets: [LAUNCHER, PL + 'persist/tests/world.ts'].concat(C_T00_T90), dirReads: MIG_DIRS,
        note: 'dbpkg (round l): all migrations up in plan order -> catalog counts + fingerprint -> full down -> C t90 empty -> re-up -> same fingerprint; PG 17.12 required; own port guard + exact data-dir PREFLIGHT.' },
      { id: 'P1', file: PL + 'db/tools/run_db_tests.cjs', kind: 'pg-c', slot: null, defaultPort: 56061, assets: [LAUNCHER, PL + 'db/fixtures/0001_syn_seed.sql'], dirReads: [MIG_DIRS[0], { dir: PL + 'db/tests', re: '^t\\d\\d_.*\\.sql$' }],
        note: 'C: db/migrations 0001-0008 up / fixtures / t01-t07 / down / t90 empty / rebuild (launcher cluster started by the pack runner).' },
      { id: 'P25', file: PL + 'persist/tests/catalog_real.test.cjs', kind: 'pg-e', slot: [55820, 55829], defaultPort: 55820,
        assets: [LAUNCHER, PL + 'tools/schema/catalog_query.sql', PL + 'tools/schema/catalog_indexes.sql', PL + 'tools/schema/catalog_objects.sql', PL + 'tools/schema/schema_coverage.cjs'], dirReads: MIG_DIRS,
        note: 'F: real catalog vs static coverage, 2,306 source columns re-derived from the migrations, negative controls.' },
      { id: 'P35', file: PL + 'persist/tests/r_d2_gate.test.cjs', kind: 'pg-e', slot: [55980, 55999], defaultPort: 55980,
        assets: [LAUNCHER, PL + 'fc/src/condition.ts', PL + 'fc/src/reconcile.ts', PL + 'persist/tests/world.ts'].concat(C_T00_T90), dirReads: MIG_DIRS,
        note: 'KD: 0033 4B / RC-5 engineering gate; six selections stay OPEN.' },
      { id: 'P32', file: PL + 'persist/tests/r_d2_4b.test.cjs', kind: 'pg-e', slot: [55880, 55889], defaultPort: 55880,
        assets: [LAUNCHER, PL + 'fc/src/condition.ts', PL + 'fc/src/reconcile.ts', PL + 'persist/tests/world.ts'].concat(C_T00_T90), dirReads: MIG_DIRS,
        note: 'JB: 0032 A-D4 4B option mirror of fc/src/condition.ts; up / down / re-up.' }
    ],
    notRun: GS_NOT_RUN.concat(OTHER_NOT_RUN)
  },
  'ship-synthetic': {
    purpose: 'Synthetic shipment command slice on a disposable DB (approve / draft / cancel / confirm / ready-cancel). Not the formal page, not Live, no GS parity.',
    suites: [
      { id: 'P8', file: PL + 'persist/tests/ship_core.test.cjs', kind: 'pg-e', slot: [55630, 55639], defaultPort: 55630,
        assets: [LAUNCHER, PL + 'persist/tests/world.ts', PL + 'persist/tests/ship_core_scenarios.ts', PL + 'persist/tests/stock_bridge_fixtures.ts'].concat(C_T00_T90), dirReads: MIG_DIRS.concat([{ dir: PL + 'ship/src', re: '^[a-z0-9_]+\\.ts$' }]),
        note: 'C: approved synthetic plan -> Shipment Draft + reservations in one transaction.' },
      { id: 'P16', file: PL + 'persist/tests/ship_cancel.test.cjs', kind: 'pg-e', slot: [55660, 55669], defaultPort: 55665,
        assets: [LAUNCHER, PL + 'persist/tests/world.ts', PL + 'persist/tests/ship_cancel_scenarios.ts'].concat(C_T00_T90), dirReads: MIG_DIRS.concat([{ dir: PL + 'ship/src', re: '^[a-z0-9_]+\\.ts$' }]),
        note: 'K: Owner 1A RELEASE_RECREATE cancel + re-create.' },
      { id: 'P22', file: PL + 'persist/tests/ship_approve.test.cjs', kind: 'pg-e', slot: [55760, 55769], defaultPort: 55760,
        assets: [LAUNCHER, PL + 'persist/tests/world.ts', PL + 'persist/tests/ship_approve_scenarios.ts', PL + 'persist/tests/ship_confirm_world.ts'].concat(C_T00_T90), dirReads: MIG_DIRS.concat([{ dir: PL + 'ship/src', re: '^[a-z0-9_]+\\.ts$' }]),
        note: 'D: SHIP.PLAN.APPROVE.V1 (synthetic principal, default-deny policy).' },
      { id: 'P23', file: PL + 'persist/tests/ship_confirm.test.cjs', kind: 'pg-e', slot: [55770, 55779], defaultPort: 55770,
        assets: [LAUNCHER, PL + 'persist/tests/world.ts', PL + 'persist/tests/ship_confirm_scenarios.ts', PL + 'persist/tests/ship_confirm_world.ts'].concat(C_T00_T90), dirReads: MIG_DIRS.concat([{ dir: PL + 'ship/src', re: '^[a-z0-9_]+\\.ts$' }]),
        note: 'D: MARK_READY + CONFIRM with reservation consumption + stock movement; PO allocation HELD.' },
      { id: 'P28', file: PL + 'persist/tests/ship_ready_cancel.test.cjs', kind: 'pg-e', slot: [55800, 55809], defaultPort: 55800,
        assets: [LAUNCHER, PL + 'persist/tests/world.ts', PL + 'persist/tests/ship_ready_cancel_scenarios.ts', PL + 'persist/tests/ship_ready_cancel_world.ts'].concat(C_T00_T90), dirReads: MIG_DIRS.concat([{ dir: PL + 'ship/src', re: '^[a-z0-9_]+\\.ts$' }]),
        note: 'D: D-U22 (C) ready_to_ship cancel with a SYNTHETIC external-ops fact.' }
    ],
    notRun: GS_NOT_RUN.concat(OTHER_NOT_RUN)
  }
};

// ------------------------------------------------------------------------------------------------ misc
function systemRootDir() { const d = path.join(path.parse(process.execPath).root, 'Windows'); return process.platform === 'win32' && fs.existsSync(d) ? d : undefined; }
function minimalEnv() { const e = { TZ: 'Asia/Taipei' }; const s = systemRootDir(); if (s) e.SystemRoot = s; return e; }
function isInside(parentAbs, childAbs) { const r = path.relative(parentAbs, childAbs); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); }
function migrationRows(paths) {
  const ups = paths.filter((p) => MIG_DIRS.some((d) => p.startsWith(d.dir + '/') && p.indexOf('/', d.dir.length + 1) < 0) && /\.up\.sql$/.test(p));
  return ups.map((p) => ({ id: path.posix.basename(p).replace(/\.up\.sql$/, ''), up: p, down: p.replace(/\.up\.sql$/, '.down.sql') })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

module.exports = {
  TOOL_ID, TOOL_VERSION, LABEL_ZH, PACK_TOP, PACK_HEADER, PROFILES, PACK_TOOLS, MIG_DIRS, LAUNCHER,
  sha256, suitesDigest, parseCsvText, csvEsc, relPathProblem, nameRule, NAME_RULES, tokenize, stripComments, scanSpecifiers, scanFileLiterals, isBuiltin, SCAN_EXT,
  reparseProblem, samePathWin, systemRootDir, minimalEnv, isInside, migrationRows
};
