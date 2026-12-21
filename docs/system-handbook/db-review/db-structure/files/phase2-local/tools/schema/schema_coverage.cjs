#!/usr/bin/env node
'use strict';
// schema_coverage.cjs  (round g, lane E, 2026-12-18; lane F round h copy: ONE parser fix in viewColumns, see the 'lane F' comment; otherwise byte-identical to E's tool a7606976...)
// Regenerates the ACTUAL schema / column coverage from ALL current migrations (static SQL parse, no database),
// and maps it back to the 2,306 live source columns registered in 0003 (staging.column_map).
// Optional: --catalog <json> from a real PostgreSQL catalog (produced by the integrator; this tool never starts PG).
//
// Classes
//   source column (2,306): core | staging | unmapped        (+ six_decision flag, + bridge name hints)
//   schema column        : core-source | staging-source | system-derived
// Never claimed: column TYPES and real-data QUALITY are NOT verified (no real data was read). A run with 0
// structural anomalies is NOT acceptance.
//
// Usage
//   node schema_coverage.cjs --phase2-local <LS>/phase2-local --out <dir> [--catalog <catalog.json>] [--extra-dir <dir>]...
//        [--max-migration NNNN]   (only migrations numbered <= NNNN; default: all found)
// Migration discovery: <phase2-local>/db/migrations, <phase2-local>/persist/migrations, plus any
// <phase2-local>/<child>/migrations (one level, listing only), plus --extra-dir. Files NNNN_*.up.sql, ordered by NNNN.
// Exit: 0 = report written; 2 = usage / input error; 3 = parse integrity failure (e.g. column_map != header rows).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function die(code, msg) { console.error('ERROR ' + msg); process.exit(code); }
function args(argv) {
  const o = { extra: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--phase2-local') { o.root = v; i++; }
    else if (a === '--out') { o.out = v; i++; }
    else if (a === '--catalog') { o.catalog = v; i++; }
    else if (a === '--extra-dir') { o.extra.push(v); i++; }
    else if (a === '--max-migration') { if (!/^\d{4}$/.test(v || '')) die(2, '--max-migration needs NNNN'); o.max = v; i++; }
    else if (a === '--help') { o.help = true; }
    else die(2, 'unknown argument ' + a);
  }
  return o;
}
const A = args(process.argv);
if (A.help || !A.root || !A.out) die(2, 'usage: --phase2-local <dir> --out <dir> [--catalog <json>] [--extra-dir <dir>]');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// ---------- discovery ----------
function discover(root, extra) {
  const dirs = new Set();
  const add = (d) => { if (fs.existsSync(d) && fs.statSync(d).isDirectory()) dirs.add(path.resolve(d)); };
  add(path.join(root, 'db', 'migrations'));
  add(path.join(root, 'persist', 'migrations'));
  for (const c of fs.readdirSync(root, { withFileTypes: true })) if (c.isDirectory() && c.name !== 'tools') add(path.join(root, c.name, 'migrations'));
  for (const e of extra) add(e);
  const files = [];
  for (const d of dirs) for (const f of fs.readdirSync(d)) {
    const m = /^(\d{4})_.*\.up\.sql$/.exec(f);
    if (m) files.push({ num: m[1], name: f, dir: d, full: path.join(d, f) });
  }
  files.sort((a, b) => a.num.localeCompare(b.num) || a.name.localeCompare(b.name));
  const nums = new Map();
  for (const f of files) nums.set(f.num, (nums.get(f.num) || 0) + 1);
  const dup = [...nums].filter(([, n]) => n > 1).map(([k]) => k);
  return { dirs: [...dirs], files, dupNumbers: dup };
}

// ---------- lexer: split statements, keep raw text ----------
function splitStatements(src) {
  const out = []; let buf = '', clean = '', i = 0; const n = src.length;
  while (i < n) {
    const c = src[i], c2 = src.slice(i, i + 2);
    if (c2 === '--') { const j = src.indexOf('\n', i); const e = j < 0 ? n : j; buf += src.slice(i, e); i = e; continue; }
    if (c2 === '/*') { const j = src.indexOf('*/', i + 2); const e = j < 0 ? n : j + 2; buf += src.slice(i, e); clean += ' '; i = e; continue; }
    if (c === "'") { let j = i + 1; while (j < n) { if (src[j] === "'" && src[j + 1] === "'") { j += 2; continue; } if (src[j] === "'") break; j++; } buf += src.slice(i, j + 1); clean += src.slice(i, j + 1); i = j + 1; continue; }
    if (c === '"') { const j = src.indexOf('"', i + 1); buf += src.slice(i, j + 1); clean += src.slice(i, j + 1); i = j + 1; continue; }
    if (c === '$') { const m = /^\$([A-Za-z_]*)\$/.exec(src.slice(i, i + 64)); if (m) { const tag = m[0]; const j = src.indexOf(tag, i + tag.length); const e = j < 0 ? n : j + tag.length; buf += src.slice(i, e); clean += src.slice(i, e); i = e; continue; } }
    if (c === ';') { out.push({ raw: buf, sql: clean.trim() }); buf = ''; clean = ''; i++; continue; }
    buf += c; clean += c; i++;
  }
  if (clean.trim()) out.push({ raw: buf, sql: clean.trim() });
  return out;
}
// split on top-level commas (outside parens and quotes)
function topSplit(s, sep = ',') {
  const parts = []; let depth = 0, cur = '', q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q) { if (q === "'" && s[i + 1] === "'") { cur += s[++i]; continue; } q = null; } continue; }
    if (c === "'" || c === '"') { q = c; cur += c; continue; }
    if (c === '(') depth++; if (c === ')') depth--;
    if (c === sep && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
function matchParen(s, open) { let d = 0, q = null; for (let i = open; i < s.length; i++) { const c = s[i]; if (q) { if (c === q) q = null; continue; } if (c === "'" || c === '"') { q = c; continue; } if (c === '(') d++; else if (c === ')') { d--; if (d === 0) return i; } } return -1; }
const unq = (x) => x.trim().replace(/^"|"$/g, '');
function qname(x) { const p = x.trim().split('.').map(unq); return p.length === 1 ? 'public.' + p[0] : p.join('.'); }
const cols = (x) => topSplit(x).map(unq);

// ---------- schema model ----------
const M = { schemas: new Map(), tables: new Map(), views: new Map(), constraints: [], indexes: [], rls: [], policies: [], triggers: [], functions: [], doBlocks: [], warnings: [], columnMap: [], headerRows: 0, hdrTags: [] };
function table(name) { return M.tables.get(name); }
function addConstraint(o) { M.constraints.push(o); }
function parseColumnDef(tname, item, mig) {
  const m = /^("[^"]+"|[A-Za-z_][A-Za-z0-9_]*)\s+([\s\S]*)$/.exec(item);
  if (!m) { M.warnings.push(`${mig}: cannot parse column item in ${tname}: ${item.slice(0, 80)}`); return null; }
  const name = unq(m[1]); const rest = m[2];
  const typeM = /^([A-Za-z_][A-Za-z0-9_ ]*?(\([^)]*\))?(\[\])?)(?=\s+(NOT|NULL|DEFAULT|PRIMARY|UNIQUE|REFERENCES|CHECK|GENERATED|CONSTRAINT|COLLATE)\b|\s*$)/i.exec(rest);
  const type = typeM ? typeM[1].trim().toLowerCase() : rest.split(/\s+/)[0].toLowerCase();
  const up = rest.toUpperCase();
  const col = { name, type, notNull: /\bNOT NULL\b/.test(up) || /\bPRIMARY KEY\b/.test(up), defined_in: mig, altered_in: [] };
  if (/\bPRIMARY KEY\b/.test(up)) addConstraint({ table: tname, kind: 'PRIMARY KEY', columns: [name], def: 'inline', migration: mig });
  if (/\bUNIQUE\b/.test(up)) addConstraint({ table: tname, kind: 'UNIQUE', columns: [name], def: 'inline', migration: mig });
  const r = /\bREFERENCES\s+([A-Za-z0-9_."]+)\s*(\(([^)]*)\))?/i.exec(rest);
  if (r) addConstraint({ table: tname, kind: 'FOREIGN KEY', columns: [name], ref_table: qname(r[1]), ref_columns: r[3] ? cols(r[3]) : [], def: 'inline', migration: mig });
  if (/\bCHECK\s*\(/i.test(rest)) addConstraint({ table: tname, kind: 'CHECK', columns: [name], def: rest.slice(rest.search(/CHECK\s*\(/i)).slice(0, 200), migration: mig });
  return col;
}
function parseTableConstraint(tname, item, mig) {
  let s = item, cname = null;
  const cn = /^CONSTRAINT\s+("[^"]+"|\S+)\s+([\s\S]*)$/i.exec(s); if (cn) { cname = unq(cn[1]); s = cn[2]; }
  let m;
  if ((m = /^PRIMARY KEY\s*\(([^)]*)\)/i.exec(s))) return addConstraint({ table: tname, name: cname, kind: 'PRIMARY KEY', columns: cols(m[1]), def: s.slice(0, 200), migration: mig }), true;
  if ((m = /^UNIQUE\s*(NULLS NOT DISTINCT\s*)?\(([^)]*)\)/i.exec(s))) return addConstraint({ table: tname, name: cname, kind: 'UNIQUE', columns: cols(m[2]), def: s.slice(0, 200), migration: mig }), true;
  if ((m = /^FOREIGN KEY\s*\(([^)]*)\)\s*REFERENCES\s+([A-Za-z0-9_."]+)\s*(\(([^)]*)\))?/i.exec(s))) return addConstraint({ table: tname, name: cname, kind: 'FOREIGN KEY', columns: cols(m[1]), ref_table: qname(m[2]), ref_columns: m[4] ? cols(m[4]) : [], def: s.replace(/\s+/g, ' ').slice(0, 200), migration: mig }), true;
  if (/^CHECK\s*\(/i.test(s)) return addConstraint({ table: tname, name: cname, kind: 'CHECK', columns: [], def: s.replace(/\s+/g, ' ').slice(0, 200), migration: mig }), true;
  if (/^EXCLUDE\b/i.test(s)) return addConstraint({ table: tname, name: cname, kind: 'EXCLUDE', columns: [], def: s.replace(/\s+/g, ' ').slice(0, 200), migration: mig }), true;
  return false;
}
// extract [X:HDR sheet#idx DB01-n ...] citations from the raw text of a CREATE TABLE
function hdrTags(raw, tname, mig) {
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*("[^"]+"|[A-Za-z_][A-Za-z0-9_]*)\s+[^-]*--.*\b[A-Z]:HDR\s+([A-Za-z0-9_]+)#(\d+)\s+(DB01-\d+)?/.exec(line);
    if (m) M.hdrTags.push({ table: tname, column: unq(m[1]), sheet: m[2], column_index: Number(m[3]), db01: m[4] || '', migration: mig });
  }
}
// SQL VALUES tuple parser: returns array of arrays (strings / null / numbers as string)
function parseTuples(s) {
  const rows = []; let i = 0; const n = s.length;
  while (i < n) {
    while (i < n && s[i] !== '(') { if (/[A-Za-z]/.test(s[i]) && /^ON\s+CONFLICT/i.test(s.slice(i, i + 12))) return rows; i++; }
    if (i >= n) break; i++;
    const row = []; let cur = null;
    for (;;) {
      while (/\s/.test(s[i])) i++;
      if (s[i] === "'") { let j = i + 1, v = ''; for (;;) { if (s[j] === "'" && s[j + 1] === "'") { v += "'"; j += 2; continue; } if (s[j] === "'") break; v += s[j++]; } cur = v; i = j + 1; }
      else { let j = i; while (j < n && s[j] !== ',' && s[j] !== ')') j++; const t = s.slice(i, j).trim(); cur = /^NULL$/i.test(t) ? null : t; i = j; }
      while (/\s/.test(s[i])) i++;
      row.push(cur);
      if (s[i] === ',') { i++; continue; }
      if (s[i] === ')') { i++; break; }
      throw new Error('tuple parse error near ' + s.slice(i, i + 40));
    }
    rows.push(row);
  }
  return rows;
}
function viewColumns(sql) {
  // SELECT list of the first top-level SELECT ... FROM
  const m = /\bAS\s+(SELECT|WITH)\b/i.exec(sql); if (!m) return [];
  let body = sql.slice(m.index + 3).trim();
  if (/^WITH\b/i.test(body)) return ['<WITH: columns not statically resolved>'];
  body = body.replace(/^SELECT\s+(DISTINCT\s+(ON\s*\([^)]*\)\s*)?)?/i, '');
  // cut at top-level FROM
  let depth = 0, q = null, end = body.length;
  for (let i = 0; i < body.length; i++) { const c = body[i]; if (q) { if (c === q) q = null; continue; } if (c === "'" || c === '"') { q = c; continue; } if (c === '(') depth++; else if (c === ')') depth--; else if (depth === 0 && /^\sFROM\s/i.test(body.slice(i, i + 6)) && !/\bIS\s+(NOT\s+)?DISTINCT\s*$/i.test(body.slice(0, i))) { end = i; break; } } // lane F round h: skip IS [NOT] DISTINCT FROM (found by the real catalog: staging.v_six_d3_d4_derive_join)
  return topSplit(body.slice(0, end)).map((e) => { const a = /\bAS\s+("[^"]+"|[A-Za-z_][A-Za-z0-9_]*)\s*$/i.exec(e); if (a) return unq(a[1]); const d = /([A-Za-z_][A-Za-z0-9_]*|"[^"]+")\s*$/.exec(e); return d ? unq(d[1]) : '<expr>'; });
}

function parseStatement(st, mig) {
  const s = st.sql.replace(/\s+/g, ' ').trim(); if (!s) return;
  let m;
  if ((m = /^CREATE SCHEMA (IF NOT EXISTS )?("?[A-Za-z0-9_]+"?)/i.exec(s))) { M.schemas.set(unq(m[2]), mig); return; }
  if ((m = /^CREATE (UNLOGGED |TEMP |TEMPORARY )?TABLE (IF NOT EXISTS )?([A-Za-z0-9_."]+)\s*\(/i.exec(s))) {
    const tname = qname(m[3]);
    const open = s.indexOf('(', m[0].length - 1); const close = matchParen(s, open);
    const body = s.slice(open + 1, close);
    if (M.tables.has(tname) && m[2]) { M.warnings.push(`${mig}: CREATE TABLE IF NOT EXISTS ${tname} already defined in ${M.tables.get(tname).defined_in}; kept first`); return; }
    const t = { name: tname, kind: 'table', defined_in: mig, columns: new Map(), dropped_in: null };
    M.tables.set(tname, t);
    for (const item of topSplit(body)) { if (parseTableConstraint(tname, item, mig)) continue; if (/^LIKE\b/i.test(item)) { M.warnings.push(`${mig}: ${tname} uses LIKE (columns unresolved)`); continue; } const c = parseColumnDef(tname, item, mig); if (c) t.columns.set(c.name, c); }
    hdrTags(st.raw, tname, mig); return;
  }
  if ((m = /^CREATE (UNLOGGED )?TABLE .* AS /i.exec(s))) { M.warnings.push(`${mig}: CREATE TABLE AS not resolved: ${s.slice(0, 100)}`); return; }
  if ((m = /^ALTER TABLE (IF EXISTS )?(ONLY )?([A-Za-z0-9_."]+) ([\s\S]*)$/i.exec(s))) {
    const tname = qname(m[3]); const t = table(tname);
    for (const act of topSplit(m[4])) {
      let a;
      if (/^ENABLE ROW LEVEL SECURITY/i.test(act) || /^FORCE ROW LEVEL SECURITY/i.test(act)) { M.rls.push({ table: tname, action: act.toUpperCase(), migration: mig }); continue; }
      if (/^DISABLE ROW LEVEL SECURITY/i.test(act)) { M.rls.push({ table: tname, action: 'DISABLE', migration: mig }); continue; }
      if (!t) { M.warnings.push(`${mig}: ALTER on unknown table ${tname}: ${act.slice(0, 80)}`); continue; }
      if ((a = /^ADD (COLUMN )?(IF NOT EXISTS )?([\s\S]*)$/i.exec(act)) && !/^ADD (CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|EXCLUDE)\b/i.test(act)) { const c = parseColumnDef(tname, a[3], mig); if (c) { if (t.columns.has(c.name)) M.warnings.push(`${mig}: ADD COLUMN ${tname}.${c.name} exists`); else t.columns.set(c.name, c); } continue; }
      if ((a = /^ADD ([\s\S]*)$/i.exec(act))) { if (!parseTableConstraint(tname, a[1], mig)) M.warnings.push(`${mig}: unparsed ADD on ${tname}: ${act.slice(0, 80)}`); continue; }
      if ((a = /^DROP CONSTRAINT (IF EXISTS )?("?[A-Za-z0-9_]+"?)/i.exec(act))) { const nm = unq(a[2]); const tb = tname.split('.').pop();
        const auto = (k) => k.name ? k.name : k.kind === 'PRIMARY KEY' ? tb + '_pkey' : k.kind === 'UNIQUE' ? tb + '_' + k.columns.join('_') + '_key' : k.kind === 'FOREIGN KEY' ? tb + '_' + k.columns.join('_') + '_fkey' : (k.kind === 'CHECK' && k.columns.length === 1) ? tb + '_' + k.columns[0] + '_check' : null;
        const hit = M.constraints.filter((k) => k.table === tname && auto(k) === nm && !k.dropped_in); if (!hit.length) M.warnings.push(`${mig}: DROP CONSTRAINT ${nm} on ${tname}: named constraint not found statically (may be an auto-named inline constraint)`); hit.forEach((k) => { k.dropped_in = mig; }); M.constraints.push({ table: tname, name: nm, kind: 'DROP', columns: [], def: act, migration: mig }); continue; }
      if ((a = /^DROP (COLUMN )?(IF EXISTS )?("?[A-Za-z0-9_]+"?)/i.exec(act))) { const nm = unq(a[3]); const c = t.columns.get(nm); if (c) { c.dropped_in = mig; } else M.warnings.push(`${mig}: DROP COLUMN ${tname}.${nm} unknown`); continue; }
      if ((a = /^RENAME COLUMN ("?[A-Za-z0-9_]+"?) TO ("?[A-Za-z0-9_]+"?)/i.exec(act))) { const o = unq(a[1]), nn = unq(a[2]); const c = t.columns.get(o); if (c) { t.columns.delete(o); c.name = nn; c.renamed_from = o; c.altered_in.push(mig); t.columns.set(nn, c); } continue; }
      if ((a = /^ALTER (COLUMN )?("?[A-Za-z0-9_]+"?) ([\s\S]*)$/i.exec(act))) { const c = t.columns.get(unq(a[2])); if (c) { c.altered_in.push(mig); if (/SET NOT NULL/i.test(a[3])) c.notNull = true; if (/DROP NOT NULL/i.test(a[3])) c.notNull = false; const ty = /^(SET DATA )?TYPE ([^ ]+)/i.exec(a[3]); if (ty) c.type = ty[2].toLowerCase(); } continue; }
      M.warnings.push(`${mig}: unparsed ALTER action on ${tname}: ${act.slice(0, 80)}`);
    }
    return;
  }
  if ((m = /^CREATE (UNIQUE )?INDEX (CONCURRENTLY )?(IF NOT EXISTS )?("?[A-Za-z0-9_]+"?) ON (ONLY )?([A-Za-z0-9_."]+)\s*(USING \w+\s*)?\(/i.exec(s))) {
    const open = m[0].length - 1; const close = matchParen(s, open);
    const where = /\bWHERE\b([\s\S]*)$/i.exec(s.slice(close + 1));
    M.indexes.push({ name: unq(m[4]), table: qname(m[6]), unique: !!m[1], columns: s.slice(open + 1, close), where: where ? where[1].trim() : '', migration: mig });
    if (m[1]) addConstraint({ table: qname(m[6]), name: unq(m[4]), kind: where ? 'UNIQUE INDEX (partial)' : 'UNIQUE INDEX', columns: topSplit(s.slice(open + 1, close)).map(unq), def: where ? 'WHERE ' + where[1].trim() : '', migration: mig });
    return;
  }
  if ((m = /^CREATE (OR REPLACE )?(MATERIALIZED )?VIEW (IF NOT EXISTS )?([A-Za-z0-9_."]+)/i.exec(s))) {
    const vname = qname(m[4]); M.views.set(vname, { name: vname, kind: m[2] ? 'matview' : 'view', defined_in: M.views.has(vname) ? M.views.get(vname).defined_in : mig, replaced_in: M.views.has(vname) ? mig : null, columns: viewColumns(s) }); return;
  }
  if ((m = /^DROP (TABLE|VIEW|MATERIALIZED VIEW) (IF EXISTS )?([A-Za-z0-9_."]+)/i.exec(s))) { const nm = qname(m[3]); const o = M.tables.get(nm) || M.views.get(nm); if (o) o.dropped_in = mig; return; }
  if ((m = /^CREATE POLICY ("?[^"]+"?|\S+) ON ([A-Za-z0-9_."]+)/i.exec(s))) { M.policies.push({ name: unq(m[1]), table: qname(m[2]), def: s.slice(0, 200), migration: mig }); return; }
  if ((m = /^CREATE (OR REPLACE )?(CONSTRAINT )?TRIGGER ("?[A-Za-z0-9_]+"?) [\s\S]*? ON ([A-Za-z0-9_."]+)/i.exec(s))) { M.triggers.push({ name: unq(m[3]), table: qname(m[4]), migration: mig, def: s.slice(0, 160), constraint: !!m[2] }); return; } // lane F: constraint flag
  if ((m = /^DROP TRIGGER (IF EXISTS )?("?[A-Za-z0-9_]+"?) ON ([A-Za-z0-9_."]+)/i.exec(s))) { M.triggers.push({ name: unq(m[2]), table: qname(m[3]), migration: mig, def: 'DROP' }); return; }
  if ((m = /^CREATE (OR REPLACE )?FUNCTION ([A-Za-z0-9_."]+)/i.exec(s))) { M.functions.push({ name: qname(m[2]), migration: mig }); return; }
  if ((m = /^CREATE SEQUENCE (IF NOT EXISTS )?([A-Za-z0-9_."]+)/i.exec(s))) { M.functions.push({ name: qname(m[2]) + ' (sequence)', migration: mig }); return; }
  if (/^DO /i.test(s)) { M.doBlocks.push({ migration: mig, head: s.slice(0, 120) }); return; }
  if ((m = /^INSERT INTO staging\.column_map\s*\(([^)]*)\)\s*VALUES/i.exec(s))) {
    const names = cols(m[1]); const rows = parseTuples(st.sql.slice(st.sql.search(/VALUES/i) + 6));
    for (const r of rows) { const o = {}; names.forEach((k, i) => { o[k] = r[i]; }); o._migration = mig; M.columnMap.push(o); }
    return;
  }
  if ((m = /^INSERT INTO raw\.header_column\s*\(([^)]*)\)\s*VALUES/i.exec(s))) { M.headerRows += parseTuples(st.sql.slice(st.sql.search(/VALUES/i) + 6)).length; return; }
  if (/^(COMMENT|INSERT|UPDATE|DELETE|SELECT|GRANT|REVOKE|SET|BEGIN|COMMIT|ALTER (FUNCTION|SCHEMA|VIEW|SEQUENCE)|DROP (FUNCTION|SCHEMA|INDEX))/i.test(s)) return;
  M.warnings.push(`${mig}: statement not classified: ${s.slice(0, 100)}`);
}

// ---------- run ----------
const root = path.resolve(A.root);
const D = discover(root, A.extra);
if (A.max) D.files = D.files.filter((f) => f.num <= A.max);
if (!D.files.length) die(2, 'no migrations found under ' + root);
const manifest = [];
for (const f of D.files) {
  const buf = fs.readFileSync(f.full); const src = buf.toString('utf8');
  manifest.push({ migration: f.name, dir: path.relative(root, f.dir).split(path.sep).join('/'), sha256: sha(buf), bytes: buf.length });
  for (const st of splitStatements(src)) parseStatement(st, f.name.replace(/\.up\.sql$/, ''));
}
// 0019 gap etc.
const numsPresent = D.files.map((f) => Number(f.num));
const gaps = []; for (let k = Math.min(...numsPresent); k <= Math.max(...numsPresent); k++) if (!numsPresent.includes(k)) gaps.push(String(k).padStart(4, '0'));

// catalog (optional)
let catalog = null;
if (A.catalog) {
  const raw = JSON.parse(fs.readFileSync(A.catalog, 'utf8').replace(/^﻿/, ''));
  catalog = { columns: new Map(), rls: raw.rls || [], policies: raw.policies || [], constraints: raw.constraints || [], sha256: sha(fs.readFileSync(A.catalog)) };
  for (const c of raw.columns || []) catalog.columns.set(`${c.schema}.${c.table}.${c.column}`, c);
}

// live columns map
const liveCol = (tname, cname) => { const t = M.tables.get(tname); if (!t || t.dropped_in) return null; const c = t.columns.get(cname); return c && !c.dropped_in ? c : null; };
const viewHas = (vname, cname) => { const v = M.views.get(vname); return !!(v && !v.dropped_in && v.columns.includes(cname)); };

if (M.columnMap.length === 0) die(3, 'staging.column_map rows not found (0003 missing?)');
if (M.headerRows && M.headerRows !== M.columnMap.length) die(3, `header rows ${M.headerRows} != column_map rows ${M.columnMap.length}`);

const hdrIndex = new Map(); for (const h of M.hdrTags) hdrIndex.set(`${h.sheet}#${h.column_index}`, h);
const headersBySheet = new Map(); for (const r of M.columnMap) { if (!headersBySheet.has(r.sheet)) headersBySheet.set(r.sheet, new Set()); headersBySheet.get(r.sheet).add(r.live_header); }
const sheetTargets = new Map(); // core table -> sheets citing it
// bridge affinity (editorial, lane E): which live sheet each 0017 bridge snapshot table mirrors. NAME MATCH ONLY.
const BRIDGE_AFFINITY = { 'ship.source_warehouse_rows': ['warehouses'], 'ship.source_listing_rows': ['marketplace_skus'], 'ship.source_stock_rows': ['factory_stock', 'overseas_inventory_snapshot'], 'ship.source_stock_ledger_rows': ['factory_stock_movements', 'overseas_inventory_movements'] };
const sourceRows = []; const schemaRef = new Map(); // "schema.table.col" -> [source refs]
const ref = (k, v) => { if (!schemaRef.has(k)) schemaRef.set(k, []); schemaRef.get(k).push(v); };
for (const r of M.columnMap) {
  const id = `${r.sheet}#${r.column_index}`;
  let coreTarget = '', coreIn = '', coreHow = '';
  if (r.core_table && r.core_column) {
    const tn = qname(r.core_table.includes('.') ? r.core_table : 'core.' + r.core_table);
    const c = liveCol(tn, r.core_column);
    if (c) { coreTarget = `${tn}.${r.core_column}`; coreIn = c.defined_in; coreHow = 'column_map.core_table/core_column'; }
    else coreHow = `column_map names ${tn}.${r.core_column} but it is NOT in the parsed schema`;
  }
  if (!coreTarget && hdrIndex.has(id)) {
    const h = hdrIndex.get(id); const c = liveCol(h.table, h.column);
    if (c) { coreTarget = `${h.table}.${h.column}`; coreIn = h.migration; coreHow = `HDR citation ${h.db01}`; }
  }
  const sv = qname(r.staging_view); const stagingOk = viewHas(sv, r.staging_column);
  let cls = coreTarget ? 'core' : stagingOk ? 'staging' : 'unmapped';
  // bridge hints: ship.source_*_rows raw_<header> columns (name match only, NOT a mapping)
  const hints = [];
  for (const [tn, t] of M.tables) { if (t.dropped_in || !(BRIDGE_AFFINITY[tn] || []).includes(r.sheet)) continue; if (t.columns.has('raw_' + r.live_header) && !t.columns.get('raw_' + r.live_header).dropped_in) hints.push(`${tn}.raw_${r.live_header}`); }
  if (coreTarget) ref(coreTarget, id); if (stagingOk) ref(`${sv}.${r.staging_column}`, id);
  let catalogCheck = '';
  if (catalog && coreTarget) catalogCheck = catalog.columns.has(coreTarget) ? 'CATALOG_PRESENT' : 'CATALOG_MISSING';
  sourceRows.push({
    sheet: r.sheet, column_index: r.column_index, live_header: r.live_header, class: cls,
    six_decision_id: r.six_decision_id || '', core_target: coreTarget, core_defined_in: coreIn, core_mapping_basis: coreHow,
    staging_view: sv, staging_column: r.staging_column, staging_present: stagingOk ? 'Y' : 'N',
    db01_disposition_id: r.disposition_id, disposition: r.disposition, type_status: r.type_status, column_map_core_status: r.core_status,
    bridge_name_hints: hints.join(' | '), catalog_check: catalogCheck,
    verification: 'TYPE_NOT_VERIFIED; REAL_DATA_NOT_PROFILED; STRUCTURE_ONLY'
  });
}
// schema-side columns
const schemaRows = [];
for (const [tn, t] of M.tables) for (const [cn, c] of t.columns) {
  const k = `${tn}.${cn}`; const src = schemaRef.get(k) || [];
  const cls = src.length ? 'core-source' : 'system-derived';
  const sysReason = src.length ? '' : (/^sys_/.test(cn) ? 'engineering sys_* column' : /^(raw|ship|ship_cancel|ship_wh|jobs|outbox|audit|persist|ref)\./.test(tn) || !/^core\./.test(tn) ? 'engineering / command / bridge table (no source header mapping)' : 'core column without a source header mapping');
  schemaRows.push({ object: tn, kind: 'table', column: cn, type: c.type, not_null: c.notNull ? 'Y' : 'N', defined_in: c.defined_in, altered_in: c.altered_in.join(' '), dropped_in: c.dropped_in || t.dropped_in || '', class: cls, source_refs: src.join(' '), note: sysReason, catalog_check: catalog ? (catalog.columns.has(k) ? 'CATALOG_PRESENT' : 'CATALOG_MISSING') : '' });
}
for (const [vn, v] of M.views) for (const cn of v.columns) {
  const k = `${vn}.${cn}`; const src = schemaRef.get(k) || [];
  schemaRows.push({ object: vn, kind: v.kind, column: cn, type: '(view)', not_null: '', defined_in: v.defined_in, altered_in: v.replaced_in || '', dropped_in: v.dropped_in || '', class: src.length ? 'staging-source' : 'system-derived', source_refs: src.length > 3 ? src.slice(0, 3).join(' ') + ` (+${src.length - 3})` : src.join(' '), note: src.length ? '' : (cn.startsWith('_') ? 'lineage column' : 'derived / classification view column'), catalog_check: catalog ? (catalog.columns.has(k) ? 'CATALOG_PRESENT' : 'CATALOG_MISSING') : '' });
}
// catalog-only columns
const catalogOnly = [];
if (catalog) { const known = new Set(schemaRows.map((r) => `${r.object}.${r.column}`)); for (const [k, c] of catalog.columns) if (!known.has(k) && !/^(pg_|information_schema)/.test(c.schema)) catalogOnly.push(k); }

// ---------- outputs ----------
fs.mkdirSync(A.out, { recursive: true });
const csv = (rows) => { if (!rows.length) return ''; const h = Object.keys(rows[0]); const e = (v) => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }; return h.join(',') + '\n' + rows.map((r) => h.map((k) => e(r[k])).join(',')).join('\n') + '\n'; };
const wr = (n, s) => { fs.writeFileSync(path.join(A.out, n), s); };
wr('COVERAGE-SOURCE-COLUMNS.csv', csv(sourceRows));
wr('COVERAGE-SCHEMA-COLUMNS.csv', csv(schemaRows));
const consRows = M.constraints.map((k) => ({ table: k.table, name: k.name || '', kind: k.kind, columns: (k.columns || []).join(' '), ref_table: k.ref_table || '', ref_columns: (k.ref_columns || []).join(' '), migration: k.migration, dropped_in: k.dropped_in || '', def: k.def || '' }));
wr('KEYS-CONSTRAINTS.csv', csv(consRows));
// lane F round h: trigger + function lists for the real-catalog comparison (statement-level CREATE only; DO / EXECUTE-created objects are not seen)
wr('TRIGGERS.csv', csv(M.triggers.map((t) => ({ table: t.table, name: t.name, action: t.def === 'DROP' ? 'DROP' : 'CREATE', constraint_trigger: t.constraint ? 'Y' : 'N', migration: t.migration }))) || 'table,name,action,constraint_trigger,migration\n');
wr('FUNCTIONS.csv', csv(M.functions.map((x) => ({ name: x.name, migration: x.migration }))) || 'name,migration\n');
const count = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const srcByClass = count(sourceRows, (r) => r.class);
const six = sourceRows.filter((r) => r.six_decision_id);
const coreBySource = count(sourceRows.filter((r) => r.class === 'core'), (r) => r.core_defined_in);
const schemaByClass = count(schemaRows.filter((r) => !r.dropped_in), (r) => `${r.kind}:${r.class}`);
const tablesLive = [...M.tables.values()].filter((t) => !t.dropped_in);
const bySchema = count(tablesLive, (t) => t.name.split('.')[0]);
const mismatches = sourceRows.filter((r) => /NOT in the parsed schema/.test(r.core_mapping_basis));
const hintRows = sourceRows.filter((r) => r.bridge_name_hints);
const summary = {
  tool: 'schema_coverage.cjs', generated_at: new Date().toISOString(), phase2_local: root, max_migration: A.max || 'ALL', migration_dirs: D.dirs.map((d) => path.relative(root, d).split(path.sep).join('/')),
  migrations: manifest, migration_number_gaps: gaps, duplicate_numbers: D.dupNumbers,
  catalog: catalog ? { file: path.resolve(A.catalog), sha256: catalog.sha256, columns: catalog.columns.size, catalog_only_columns: catalogOnly.length } : 'NOT_PROVIDED (static parse only; integrator may rerun with --catalog)',
  source_columns: { total: sourceRows.length, header_rows_in_0003: M.headerRows, by_class: srcByClass, six_decision_columns: six.map((r) => `${r.six_decision_id} ${r.sheet}.${r.live_header} -> ${r.class}`), core_by_defining_migration: coreBySource, column_map_core_target_missing: mismatches.length, bridge_name_hint_rows: hintRows.length },
  schema: { schemas: [...M.schemas.keys()], tables: tablesLive.length, tables_by_schema: bySchema, views: [...M.views.values()].filter((v) => !v.dropped_in).length, columns_by_class: schemaByClass, constraints_by_kind: count(M.constraints.filter((k) => !k.dropped_in && k.kind !== 'DROP'), (k) => k.kind), unique_or_partial_indexes: M.indexes.filter((i) => i.unique).length, rls_statements: M.rls.length, policies: M.policies.length, triggers: M.triggers.length, functions: M.functions.length, do_blocks: M.doBlocks.length },
  warnings: M.warnings,
  not_verified: ['column types (every business column is text; no engineer type decision)', 'real-data quality (no authorized export; 0 business rows read)', 'actual applied catalog (unless --catalog given)', 'Supabase-specific behaviour (RLS, roles, extensions, auth)'],
  acceptance_statement: 'STRUCTURE ONLY. 0 structural anomalies here is NOT data acceptance.'
};
wr('COVERAGE-SUMMARY.json', JSON.stringify(summary, null, 2) + '\n');
const md = [];
md.push('# COVERAGE-SUMMARY (generated by tools/schema_coverage.cjs; do not hand-edit)', '', `Generated ${summary.generated_at}. Static SQL parse of ${manifest.length} up-migrations; catalog: ${catalog ? 'GIVEN ' + catalog.sha256.slice(0, 12) : 'NOT PROVIDED'}.`, '', '**STRUCTURE ONLY.** Types and real-data quality are NOT verified. Zero structural anomalies is not acceptance.', '');
md.push('## Migrations parsed', '', '| migration | dir | sha256 (12) |', '|---|---|---|', ...manifest.map((m) => `| ${m.migration} | ${m.dir} | ${m.sha256.slice(0, 12)} |`), '', `Number gaps: ${gaps.join(', ') || 'none'}. Duplicate numbers: ${D.dupNumbers.join(', ') || 'none'}.`, '');
md.push('## 2,306 source columns by class', '', '| class | count |', '|---|---:|', ...Object.entries(srcByClass).map(([k, v]) => `| ${k} | ${v} |`), `| **total** | **${sourceRows.length}** |`, '', `Core columns by defining migration: ${Object.entries(coreBySource).map(([k, v]) => `${k}=${v}`).join(', ')}.`, '', 'Six-column decisions (all OPEN):', '', ...six.map((r) => `- ${r.six_decision_id} \`${r.sheet}.${r.live_header}\` -> ${r.class}${r.core_target ? ' (' + r.core_target + ')' : ''}`), '', `column_map core targets missing from the parsed schema: ${mismatches.length}. Bridge name hints (ship.source_*_rows raw_<header>, NAME MATCH ONLY, not a mapping): ${hintRows.length} rows.`, '');
md.push('## Schema side', '', `Tables ${tablesLive.length} (${Object.entries(bySchema).map(([k, v]) => `${k} ${v}`).join(', ')}); views ${summary.schema.views}.`, '', '| object kind : class | columns |', '|---|---:|', ...Object.entries(schemaByClass).map(([k, v]) => `| ${k} | ${v} |`), '', `Constraints: ${Object.entries(summary.schema.constraints_by_kind).map(([k, v]) => `${k} ${v}`).join(', ')}. RLS statements ${M.rls.length}; policies ${M.policies.length}; triggers ${M.triggers.length}; functions ${M.functions.length}.`, '');
md.push('## Parser warnings', '', ...(M.warnings.length ? M.warnings.map((w) => '- ' + w) : ['- none']), '');
if (catalog) md.push('## Catalog comparison', '', `Catalog columns ${catalog.columns.size}; columns only in catalog: ${catalogOnly.length}; parsed columns missing from catalog: ${schemaRows.filter((r) => r.catalog_check === 'CATALOG_MISSING').length}.`, '', ...catalogOnly.slice(0, 200).map((k) => '- catalog only: ' + k), '');
wr('COVERAGE-SUMMARY.md', md.join('\n') + '\n');
console.log(`SUMMARY migrations=${manifest.length} source_columns=${sourceRows.length} ` + Object.entries(srcByClass).map(([k, v]) => `${k}=${v}`).join(' ') + ` six=${six.length} tables=${tablesLive.length} views=${summary.schema.views} schema_columns=${schemaRows.length} warnings=${M.warnings.length} catalog=${catalog ? 'given' : 'none'}`);
