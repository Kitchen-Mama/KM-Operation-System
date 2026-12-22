#!/usr/bin/env node
'use strict';
// dbpkg verify (lane LD, round l): re-read EVERY file of a pack and refuse on any missing / extra / drifted / aliased file.
// CANDIDATE ONLY, NOT SHARED (僅候選、未外傳). Read-only: writes nothing.
//
//   node verify.cjs --pack <pack dir>        (inside a pack: node files/phase2-local/tools/dbpkg/verify.cjs --pack .)
//
// Rules:
//   top level must be exactly PACK-MANIFEST.csv, README-zh.md, VERSION.json, files/ (anything else: EXTRA)
//   VERSION.json pack_manifest_sha256 / readme_sha256 / files / migration_digest must match what is on disk
//   every PACK-MANIFEST row: safe relative path (no .., absolute, drive, colon, backslash ...), no restricted / excluded NAME
//     (refused by name, never opened), present, plain file, not reached through a link / junction, bytes + sha256 equal
//   extra entries: only the directories that the rows imply are listed, each single-level; an entry that is neither a row nor
//     an implied directory is EXTRA (an unlisted directory is reported, never descended). No other directory is read.
// Exit 0 = every check passed; 1 = refused (each problem printed); 2 = usage.

const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');

function verifyPack(packDir) {
  const lines = []; const problems = []; let version = null;
  const bad = (code, detail) => { problems.push({ code, detail }); lines.push('REFUSED ' + code + ' ' + detail); };
  const root = path.resolve(packDir);
  let st; try { st = fs.lstatSync(root); } catch (e) { bad('PACK_MISSING', root); return done(); }
  if (st.isSymbolicLink() || !st.isDirectory()) { bad('PACK_NOT_PLAIN_DIR', root); return done(); }

  // top level
  const top = fs.readdirSync(root);
  for (const n of top) if (!L.PACK_TOP.includes(n)) bad('EXTRA', n + (L.nameRule(n) ? ' (name rule ' + L.nameRule(n) + ', not opened)' : ''));
  for (const n of L.PACK_TOP) if (!top.includes(n)) bad('MISSING', n);
  if (problems.some((p) => p.code === 'MISSING')) return done();
  for (const n of L.PACK_TOP) { const s = fs.lstatSync(path.join(root, n)); if (s.isSymbolicLink() || (n === 'files' ? !s.isDirectory() : !s.isFile())) bad('REPARSE_POINT', n); }
  if (problems.length) return done();

  const csvBuf = fs.readFileSync(path.join(root, 'PACK-MANIFEST.csv'));
  const readmeBuf = fs.readFileSync(path.join(root, 'README-zh.md'));
  try { version = JSON.parse(fs.readFileSync(path.join(root, 'VERSION.json'), 'utf8')); } catch (e) { bad('VERSION_UNREADABLE', e.message); return done(); }
  if (version.tool !== L.TOOL_ID || version.label !== L.LABEL_ZH) bad('VERSION_LABEL', 'tool / label (' + L.LABEL_ZH + ') missing');
  if (version.pack_manifest_sha256 !== L.sha256(csvBuf)) bad('PACK_MANIFEST_DRIFT', 'PACK-MANIFEST.csv sha256 ' + L.sha256(csvBuf) + ' != VERSION.json ' + version.pack_manifest_sha256);
  if (version.readme_sha256 !== L.sha256(readmeBuf)) bad('README_DRIFT', 'README-zh.md sha256 != VERSION.json readme_sha256');

  { // round m (MC2): suites digest printed in the hashed README must equal the digest of VERSION.json suites
    const m = /Suite 清單 digest[^\n]*?：`([0-9a-f]{64})`/.exec(readmeBuf.toString('utf8'));
    if (m) { if (!Array.isArray(version.suites) || L.suitesDigest(version.suites) !== m[1]) bad('SUITES_DIGEST', 'VERSION.json suites digest ' + (Array.isArray(version.suites) ? L.suitesDigest(version.suites).slice(0, 16) : 'none') + ' != README ' + m[1].slice(0, 16)); }
    else lines.push('NOTE SUITES_DIGEST_ABSENT (pack built before round m: suite list / fixed args are not hash-covered)');
  }
  let table; try { table = L.parseCsvText(csvBuf.toString('utf8')); } catch (e) { bad('PACK_MANIFEST_CSV', e.message); return done(); }
  if ((table[0] || []).join(',') !== L.PACK_HEADER) { bad('PACK_MANIFEST_HEADER', (table[0] || []).join(',')); return done(); }
  const rows = new Map();
  for (const r of table.slice(1)) {
    const p = r[0];
    const prob = L.relPathProblem(p);
    if (prob) { bad('ROW_' + prob, JSON.stringify(p)); continue; }
    const nr = L.nameRule(p);
    if (nr) { bad('RESTRICTED_NAME', nr + ' ' + p + ' (not opened)'); continue; }
    if (rows.has(p)) { bad('ROW_DUPLICATE', p); continue; }
    if (!/^[0-9a-f]{64}$/.test(r[1] || '') || !/^\d+$/.test(r[2] || '')) { bad('ROW_MALFORMED', p); continue; }
    rows.set(p, { sha256: r[1], bytes: Number(r[2]) });
  }
  if (version.files !== rows.size) bad('VERSION_FILE_COUNT', 'VERSION.json files ' + version.files + ' != rows ' + rows.size);
  if (problems.length) return done();

  // migration digest recomputed from the rows (the pack cannot carry a different migration set than it claims)
  const migs = L.migrationRows([...rows.keys()]);
  const digest = L.sha256(Buffer.from(migs.map((m) => m.id + ' ' + (rows.get(m.up) || {}).sha256 + ' ' + ((rows.get(m.down) || {}).sha256 || null)).join('\n') + '\n', 'utf8'));
  if (migs.length && digest !== version.migration_digest) bad('MIGRATION_DIGEST', digest + ' != VERSION.json ' + version.migration_digest);
  for (const m of migs) if (!rows.has(m.down)) bad('MIGRATION_DOWN_MISSING', m.down);

  // implied directories, each listed single-level
  const filesRoot = path.join(root, 'files');
  const dirs = new Map([['', new Set()]]);
  for (const p of rows.keys()) {
    const seg = p.split('/');
    for (let i = 0; i < seg.length; i++) {
      const parent = seg.slice(0, i).join('/');
      if (!dirs.has(parent)) dirs.set(parent, new Set());
      dirs.get(parent).add(seg[i]);
    }
  }
  for (const [d, kids] of dirs) {
    const abs = d ? path.join(filesRoot, ...d.split('/')) : filesRoot;
    let s; try { s = fs.lstatSync(abs); } catch (e) { bad('MISSING_DIR', 'files/' + d); continue; }
    if (s.isSymbolicLink() || !s.isDirectory()) { bad('REPARSE_POINT', 'files/' + d + ' is not a plain directory'); continue; }
    for (const n of fs.readdirSync(abs)) if (!kids.has(n)) { const rel = d ? d + '/' + n : n; const nr = L.nameRule(rel); bad('EXTRA', 'files/' + rel + (nr ? ' (name rule ' + nr + ', not opened)' : '')); }
  }

  // every row re-read
  let ok = 0;
  for (const [p, r] of rows) {
    const abs = path.join(filesRoot, ...p.split('/'));
    const rp = L.reparseProblem(filesRoot, abs);
    if (rp === 'MISSING') { bad('MISSING', 'files/' + p); continue; }
    if (rp) { bad(rp, 'files/' + p); continue; }
    if (!fs.lstatSync(abs).isFile()) { bad('NOT_A_FILE', 'files/' + p); continue; }
    const buf = fs.readFileSync(abs);
    if (buf.length !== r.bytes || L.sha256(buf) !== r.sha256) { bad('HASH_DRIFT', 'files/' + p + ' sha256 ' + L.sha256(buf).slice(0, 16) + ' / ' + buf.length + ' B != ' + r.sha256.slice(0, 16) + ' / ' + r.bytes + ' B'); continue; }
    ok++;
  }
  lines.push('READBACK rows=' + rows.size + ' match=' + ok);
  return done();

  function done() {
    const summary = { ok: problems.length === 0, problems: problems.length, codes: [...new Set(problems.map((p) => p.code))] };
    lines.push('VERIFY ' + (summary.ok ? 'PASS' : 'REFUSED') + ' problems=' + problems.length + (summary.codes.length ? ' codes=' + summary.codes.join(',') : ''));
    return { ok: summary.ok, problems, lines, summary, version };
  }
}

module.exports = { verifyPack };

if (require.main === module) {
  const av = process.argv.slice(2);
  if (av.length !== 2 || av[0] !== '--pack') { console.error('usage: node verify.cjs --pack <pack dir>'); process.exit(2); }
  const r = verifyPack(av[1]);
  for (const l of r.lines) console.log(l);
  process.exit(r.ok ? 0 : 1);
}
