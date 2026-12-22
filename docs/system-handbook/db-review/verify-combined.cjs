#!/usr/bin/env node
'use strict';
// dbpkg verify_combined (lane MC2, round m). CANDIDATE ONLY, NOT SHARED (候選，未核准不外傳). Read-only: writes nothing.
// ROUND-N LANE N2 COPY (r3 layout, 2026-12-22). Origin: phase2-local/tools/dbpkg/verify_combined.cjs sha256
//   5347da66d6c646d0575a0a457ab397b89ba5ff65cd097a2a104a04317a97708a (CODE, not edited). r3 changes, each marked "r3:":
//   root set + owner/ + shared-evidence/; one generic explicit-directory EXTRA check; neutral LF_BASELINE wording (no
//   "round-l frozen" claim); 7 r3 claims (no mixed baseline wording, six source columns vs Owner permission columns,
//   no "2,306 = migration complete", BC rows vs the build's --bc-results, BOM on human CSVs, evidence triage, no "bug" label).
//
// Verifies the PORTABLE COMBINED LAYOUT = LF text review pack (lf-pack/) + executable DB pack (db-structure/) + root files.
// The same file is copied to the layout root as verify-combined.cjs (then it uses only files inside the layout).
//
//   node verify-combined.cjs --root . [--expect-manifest-sha <64 hex>]
//
// Checks (each problem is printed; exit 0 only when there is none):
//   top level == exactly the root file set + lf-pack/ + db-structure/ (anything else: EXTRA)
//   COMBINED-MANIFEST.csv sha256 == COMBINED-VERSION.json (and == --expect-manifest-sha when given: the out-of-band pin)
//   every manifest row: safe relative path, plain file, no link, no restricted name, bytes + sha256 equal; no extra file in lf-pack/
//   db-structure/ passes the DB pack verifier (missing / extra / drift / link / restricted name / suites digest) and its
//     PACK-MANIFEST sha256 / VERSION.json sha256 / file count equal COMBINED-VERSION.json
//   share scan over every text file of the layout: user-profile path, drive path, e-mail, user name, secret token, restricted
//     name = 0 (two reviewed non-private db-pack lines are the only allowance)
//   EVIDENCE-MAP.csv: every IN_PACK target exists in the layout; every private pointer found in the lf-pack / START-HERE
//     text is listed (a pointer that is not listed is UNLISTED_POINTER); no pointer is ever IN_PACK by default
//   CLAIMS: schema / FK / crosswalk / ERD numbers are recomputed from the evidence files and compared with the prose
//     (82 engineering FK, 0 core business FK, 2,306 source columns by class, 142 tables / 3,197 columns stays UNKNOWN, six columns OPEN)
//   LF_BASELINE: reports MATCH or STALE (lf-pack/BASELINE.md names a db PACK-MANIFEST sha256 that differs from db-structure/); STALE
//     is a printed warning, not an integrity failure (r3: the text pack must then be regenerated before both are called one version).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// r3: owner entry, Ace reply form, BC engineering status, evidence triage; owner/ (four BOM CSV) and shared-evidence/ (masked copies)
const ROOT_FILES = ['START-HERE.md', 'FILE-LISTS.md', 'EVIDENCE-MAP.csv', 'COMBINED-MANIFEST.csv', 'COMBINED-VERSION.json', 'verify-combined.cjs', 'run-combined.cjs',
  'OWNER-START.md', 'ACE-REPLY-FORM.md', 'ACE-REPLY.csv', 'BC-ENGINEERING-STATUS.md', 'EVIDENCE-TRIAGE.csv'];
const ROOT_DIRS = ['lf-pack', 'db-structure', 'owner', 'shared-evidence'];
const EXPLICIT_DIRS = ['lf-pack', 'owner', 'shared-evidence']; // r3: every file below these is a COMBINED-MANIFEST row (db-structure/ has its own verifier)
const BOM = '\ufeff';
const TRIAGE_HEADER = 'pointer,r2_status,triage,reason_zh,portable_path,source_sha256,masked_replacements,gap_owner,next_step_zh';
const LABEL = '候選，未核准不外傳';
const MANIFEST_HEADER = 'path,sha256,bytes,component';
const MAP_HEADER = 'pointer,count,found_in,in_start_here,status,portable_path,reason';

function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

// ---- private-content patterns, assembled from parts so this file does not match itself (logic of LF/tools/share_scan.cjs)
const USER = ['vi', 'cz', 'h'].join('');
const RX = {
  user_profile_path: new RegExp('[A-Za-z]:[\\\\/]+' + 'Us' + 'ers' + '[\\\\/]', 'i'),
  drive_path: new RegExp('(?<![A-Za-z0-9])[A-Za-z]:[\\\\/](?![\\\\/])'),
  email: new RegExp('[A-Za-z0-9._%+-]+' + '@' + '[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}'),
  username: new RegExp(USER, 'i'),
  secret_token: new RegExp(['BEGIN [A-Z ]*PRIV' + 'ATE KEY', 'AK' + 'IA[0-9A-Z]{16}', 'gh' + 'p_[A-Za-z0-9]{20,}', 'xo' + 'x[bpas]-[A-Za-z0-9-]{10,}', 'AI' + 'za[0-9A-Za-z_-]{30,}'].join('|')),
  restricted_name: new RegExp(['apps' + 'script\\.json', 'production-' + 'config', 'production-' + 'guard', '(?:^|[\\s\'"`/(])\\.en' + 'v', '\\.xl' + 'sx\\b'].join('|'), 'i')
};
const BAD_NAME = new RegExp(['(^|/)node_' + 'modules(/|$)', '(^|/)\\.en' + 'v', '\\.xl' + 'sx?$', '\\.exe$', '\\.zip$', '\\.msi$', '\\.dll$', '\\.p12$', '\\.pem$', '\\.key$'].join('|'), 'i');
// reviewed, non-private matches inside the db pack (round l LF review): usage placeholder path + reserved example domain in a refusal test
const REVIEWED = [
  { kind: 'drive_path', file: 'db-structure/files/phase2-local/db/tools/run_db_tests.cjs', must: 'C' + ':/.../bin/psql.exe' },
  { kind: 'email', file: 'db-structure/files/phase2-local/db/tools/run_db_tests.cjs', must: '@db.example.com' }
];
const TEXT_EXT = /\.(md|csv|json|cjs|js|ts|sql|txt)$/i;
// private-workspace pointer notation used in the LF text pack
const POINTER_RX = /(?:<LF>|<LS>|<MAIN>|ROUND|LS|MAIN)\/[A-Za-z0-9_.\-\/<>]*[A-Za-z0-9_\-\/]/g;

function relProblem(p) {
  if (typeof p !== 'string' || !p) return 'EMPTY';
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.includes(':')) return 'ABSOLUTE';
  if (p.includes('\\')) return 'BACKSLASH';
  if (p.split('/').some((s) => s === '' || s === '.' || s === '..')) return 'DOT_SEGMENT';
  return null;
}

function scanText(label, text, problems, counters) {
  const lines = text.split('\n');
  for (const [k, rx] of Object.entries(RX)) {
    lines.forEach((l, i) => {
      if (!rx.test(l)) return;
      const rv = REVIEWED.find((r) => r.kind === k && r.file === label && l.includes(r.must));
      if (rv) { counters.reviewed++; return; }
      counters.hits++;
      problems.push({ code: 'SHARE_SCAN_' + k.toUpperCase(), detail: label + ':' + (i + 1) });
    });
  }
}

function pointerTokens(text) {
  const out = [];
  for (const m of text.match(POINTER_RX) || []) out.push(m.replace(/[.,;]+$/, ''));
  return out;
}

// ---- claims: prose vs numbers recomputed from the evidence files
function checkClaims(root, expect, problems, lines) {
  const rd = (rel) => { try { return fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8'); } catch (e) { return null; } };
  let pass = 0; let fail = 0;
  const claim = (id, ok, detail) => { if (ok) pass++; else { fail++; problems.push({ code: 'CLAIM_' + id, detail }); } };
  const keys = rd('lf-pack/evidence/KEYS-CONSTRAINTS.csv'); const erd = rd('lf-pack/ERD.md'); const dict = rd('lf-pack/DICTIONARY.md');
  const cw = rd('lf-pack/CROSSWALK.csv'); const gaps = rd('lf-pack/KNOWN-GAPS.md'); const dd = rd('lf-pack/DESIGN-DIFF.md'); const base = rd('lf-pack/BASELINE.md');
  const p25 = rd('lf-pack/evidence/P25-COVERAGE-SUMMARY.md'); const sh = rd('START-HERE.md');
  if ([keys, erd, dict, cw, gaps, dd, base, p25, sh].some((x) => x === null)) { claim('FILES', false, 'a claims input file is missing'); lines.push('CLAIMS pass=' + pass + ' fail=' + fail); return; }
  // FK recomputed from the key / constraint table (rows not dropped)
  const kt = parseCsv(keys); const kh = kt[0] || [];
  const iK = kh.indexOf('kind'); const iT = kh.indexOf('table'); const iR = kh.indexOf('ref_table'); const iD = kh.indexOf('dropped_in');
  claim('KEYS_HEADER', iK >= 0 && iT >= 0 && iR >= 0 && iD >= 0, 'KEYS-CONSTRAINTS.csv header: ' + kh.join('|'));
  let fk = 0; let coreCore = 0; let lineage = 0;
  for (const r of kt.slice(1)) { if (r[iK] !== 'FOREIGN KEY' || r[iD]) continue; fk++; const t = r[iT] || ''; const rt = r[iR] || ''; if (/^(core|ref)\./.test(t) && /^(core|ref)\./.test(rt)) coreCore++; if (/^(core|ref)\./.test(t) && rt === 'raw.source_row') lineage++; }
  claim('FK_COUNT', fk === expect.fk, 'FOREIGN KEY rows (not dropped) ' + fk + ' != expected ' + expect.fk);
  claim('FK_CORE_BUSINESS', coreCore === expect.core_business_fk, 'core/ref -> core/ref FK rows ' + coreCore + ' != expected ' + expect.core_business_fk);
  claim('FK_LINEAGE', lineage === expect.fk_lineage && fk - lineage === expect.fk - expect.fk_lineage, 'lineage FK ' + lineage + ' (expected ' + expect.fk_lineage + ')');
  // prose
  const num = String(expect.fk);
  claim('ERD_STATIC_CATALOG', new RegExp('FK：static ' + num + '、catalog ' + num).test(erd), 'ERD.md does not state "FK：static ' + num + '、catalog ' + num + '"');
  claim('ERD_CORE_ZERO', /core\/ref → core\/ref（業務關係）：0 條/.test(erd) && new RegExp('core 表之間 ' + expect.core_business_fk + ' 條 FK').test(erd), 'ERD.md must state 0 core business FK');
  claim('ERD_SPLIT', new RegExp('：' + expect.fk_lineage + ' 條。').test(erd) && new RegExp('：' + (expect.fk - expect.fk_lineage) + ' 條。').test(erd), 'ERD.md lineage / other split ' + expect.fk_lineage + ' + ' + (expect.fk - expect.fk_lineage));
  claim('DICT_FK', new RegExp('\\| ' + expect.pk + ' / ' + expect.fk + ' / ').test(dict) && dict.includes('PK ' + expect.pk + ' FK ' + expect.fk), 'DICTIONARY.md constraint line');
  claim('P25_FK', new RegExp('FOREIGN KEY ' + expect.fk + '\\b').test(p25), 'P25-COVERAGE-SUMMARY.md FOREIGN KEY ' + expect.fk);
  claim('P25_TABLES_VIEWS', new RegExp('Tables ' + expect.tables + ' ').test(p25) && new RegExp('views ' + expect.views + '\\b').test(p25), 'P25 tables ' + expect.tables + ' / views ' + expect.views);
  // wording that would widen the claim: the 82 are engineering FK, never "core FK" / "business FK"
  const widen = new RegExp('(core|業務|商業|business)[^\\n。|]{0,14}FK[^\\n。|]{0,8}\\b' + num + '\\b|\\b' + num + '\\b[^\\n。|]{0,8}(條|個)?\\s*(core|業務|商業|business)\\s*FK', 'i');
  const allDocs = ['START-HERE.md', 'lf-pack/ERD.md', 'lf-pack/DICTIONARY.md', 'lf-pack/KNOWN-GAPS.md', 'lf-pack/DESIGN-DIFF.md', 'lf-pack/BASELINE.md', 'lf-pack/LINEAGE.md', 'lf-pack/TESTS.md', 'lf-pack/AI-REVIEW.md', 'db-structure/README-zh.md'];
  const widened = allDocs.filter((f) => { const t = rd(f); return t && t.split('\n').some((l) => widen.test(l)); });
  claim('NO_WIDENED_FK_WORDING', widened.length === 0, 'a line calls the 82 FK core / business FK in: ' + widened.join(', '));
  // crosswalk by class
  const ct = parseCsv(cw); const ch = ct[0] || []; const iL = ch.indexOf('highest_layer_A');
  const by = {}; for (const r of ct.slice(1)) { if (r.length < 2) continue; by[r[iL]] = (by[r[iL]] || 0) + 1; }
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  claim('CROSSWALK_TOTAL', total === expect.source_columns, 'CROSSWALK rows ' + total + ' != ' + expect.source_columns);
  claim('CROSSWALK_CLASSES', by.core === expect.core && by.ref === expect.ref && by.staging === expect.staging && by.pending_decision === expect.pending, 'classes ' + JSON.stringify(by));
  const q3 = new RegExp('core ' + expect.core + '、ref ' + expect.ref + '、staging only ' + String(expect.staging).replace(/(\d)(\d{3})$/, '$1,$2') + '、待決 ' + expect.pending);
  const q3row = sh.split('\n').filter((l) => /^\| Q3 \|/.test(l)).join('\n');
  claim('START_HERE_Q3', q3row !== '' && q3.test(q3row), 'START-HERE Q3 row class counts differ from CROSSWALK');
  // vNext 142 / 3,197: stays UNKNOWN
  claim('VNEXT_UNKNOWN', /UNKNOWN/.test(dd) && /142/.test(dd) && /3,?197/.test(dd) && /UNKNOWN/.test(base), 'DESIGN-DIFF / BASELINE must keep 142 / 3,197 as UNKNOWN');
  const lied = allDocs.concat(['lf-pack/AI-REVIEW.md']).filter((f) => { const t = rd(f); return t && t.split('\n').some((l) => /142[^\n]{0,24}3,?197/.test(l) && /(已驗證|已核對|VERIFIED|verified)/.test(l) && !/UNKNOWN|無法|未|不能|NOT|not/.test(l)); });
  claim('VNEXT_NOT_CLAIMED_VERIFIED', lied.length === 0, '142 / 3,197 called verified in: ' + lied.join(', '));
  // six columns: all OPEN
  claim('SIX_OPEN', ['A-D1', 'A-D2', 'A-D3', 'A-D4', 'A-D5', 'A-D6'].every((d) => gaps.includes(d)) && /六欄 OPEN/.test(gaps) && /全部 OPEN/.test(gaps), 'KNOWN-GAPS G-01 must list A-D1..A-D6 as OPEN');
  // unverified list present, separate from the FK claim
  claim('UNVERIFIED_LISTED', /G-02/.test(gaps) && /G-03/.test(gaps) && /G-06/.test(gaps) && /G-07/.test(gaps) && /G-04/.test(gaps), 'KNOWN-GAPS must list types / business keys / RLS / Supabase / real data');
  checkClaimsR3(root, rd, claim);
  lines.push('CLAIMS pass=' + pass + ' fail=' + fail + ' (fk ' + fk + ' engineering, ' + coreCore + ' core business; crosswalk ' + total + ' ' + JSON.stringify(by) + ')');
}

// r3 claims: wording / separation / BC / BOM / triage, recomputed from the layout's own files
function checkClaimsR3(root, rd, claim) {
  let version = {}; try { version = JSON.parse(rd('COMBINED-VERSION.json') || '{}'); } catch (e) { version = {}; }
  const sh = rd('START-HERE.md') || ''; const os = rd('OWNER-START.md') || '';
  // (1) one baseline: the entry never says both "round-l frozen text" and "same as the round-l share list"
  const mixed = [/第 l 輪凍結的文字基準/, /第 l 輪凍結文字/, /與第 l 輪分享清單[^\n]{0,8}(相同|一致)/, /lf-pack\/` 是第 l 輪/];
  claim('R3_ONE_BASELINE', /km-db-candidate-r3/.test(sh) && !mixed.some((rx) => rx.test(sh)) && !mixed.some((rx) => rx.test(rd('FILE-LISTS.md') || '')) && !/round-l frozen/.test(JSON.stringify(version.lf || {})), 'START-HERE / FILE-LISTS / COMBINED-VERSION lf.note must name r3 and must not call lf-pack the round-l frozen text');
  // (2) six source columns A-D1..A-D6 are not the Owner's six permission columns (both entries say so)
  const sep = (t) => /A-D1/.test(t) && /A-D6/.test(t) && /OPEN/.test(t) && /權限六欄/.test(t) && /不是同一件事/.test(t);
  claim('R3_SIX_SEPARATE', sep(sh) && sep(os), 'START-HERE and OWNER-START must keep A-D1..A-D6 OPEN and separate them from the Owner permission columns');
  // (3) "every source column has a destination" is never written as migration complete
  const docs = ['START-HERE.md', 'OWNER-START.md', 'BC-ENGINEERING-STATUS.md', 'ACE-REPLY-FORM.md', 'FILE-LISTS.md'];
  const over = docs.filter((f) => (rd(f) || '').split('\n').some((l) => /2,?306/.test(l) && /(移植完成|遷移完成|搬移完成|migration complete)/i.test(l) && !/(不|未|≠|非|NOT|not)/.test(l)));
  claim('R3_NO_MIGRATION_COMPLETE', over.length === 0, '2,306 called migration complete in: ' + over.join(', '));
  // (4) BC-11 / BC-12 / BC-21 rows equal the build's --bc-results (or stay un-PASS when none was given)
  const bc = version.bc || {}; const bt = parseCsv((rd('owner/BUSINESS-CASES.csv') || '').replace(/^\ufeff/, ''));
  const bh = bt[0] || []; const iId = bh.indexOf('case_id'); const iRes = bh.indexOf('port_actual_result');
  const bad = [];
  for (const id of [...new Set(['BC-11', 'BC-12', 'BC-21'].concat((bc.rows || []).map((r) => r.id)))]) {
    const row = bt.find((r) => r[iId] === id); if (!row) { bad.push(id + ' missing'); continue; }
    const want = (bc.rows || []).find((r) => r.id === id);
    if (!want) { if (/^PASS/.test(row[iRes] || '')) bad.push(id + ' PASS without --bc-results'); }
    else if (!(row[iRes] || '').startsWith(want.status + '（')) bad.push(id + ' != ' + want.status);
  }
  claim('R3_BC_ROWS', iId >= 0 && iRes >= 0 && bad.length === 0, 'BUSINESS-CASES BC rows: ' + bad.join('; '));
  // (5) every CSV meant to be opened by a person starts with a UTF-8 BOM
  const human = ['owner/SHEET-TO-TABLE.csv', 'owner/BUSINESS-CASES.csv', 'owner/DIFF-TABLE.csv', 'owner/OWNER-REPLY.csv', 'ACE-REPLY.csv', 'EVIDENCE-TRIAGE.csv'];
  const noBom = human.filter((f) => { const t = rd(f); return t === null || !t.startsWith(BOM); });
  claim('R3_BOM', noBom.length === 0, 'CSV without UTF-8 BOM: ' + noBom.join(', '));
  // (6) evidence triage: header, counts equal COMBINED-VERSION.json, every shared copy is one NEEDED row, every NEEDED row has a target
  const tt = parseCsv((rd('EVIDENCE-TRIAGE.csv') || '').replace(/^\ufeff/, ''));
  const th = (tt[0] || []).join(','); const trows = tt.slice(1).filter((r) => r.length >= 9);
  const cnt = {}; for (const r of trows) cnt[r[2]] = (cnt[r[2]] || 0) + 1;
  const tv = version.triage || {};
  const sharedFiles = Object.keys(version.shared_evidence || {});
  const targets = trows.filter((r) => r[2] === 'NEEDED_FOR_THIS_BATCH').map((r) => r[4]);
  const okTri = th === TRIAGE_HEADER && trows.length === tv.total && ['NEEDED_FOR_THIS_BATCH', 'NOT_NEEDED', 'NEEDED_BUT_NOT_SHAREABLE'].every((k) => (cnt[k] || 0) === (tv[k] || 0))
    && Object.keys(cnt).every((k) => ['NEEDED_FOR_THIS_BATCH', 'NOT_NEEDED', 'NEEDED_BUT_NOT_SHAREABLE'].includes(k))
    && targets.every((p) => p && rd(p.replace(/\/$/, '') + (p.endsWith('/') ? '/PACK-MANIFEST.csv' : '')) !== null)
    && sharedFiles.filter((f) => !f.startsWith('shared-evidence/bc/')).every((f) => targets.filter((p) => p === f).length === 1)
    && trows.filter((r) => r[2] === 'NEEDED_BUT_NOT_SHAREABLE').every((r) => r[7] && r[8]);
  claim('R3_TRIAGE', okTri, 'EVIDENCE-TRIAGE.csv header / counts ' + JSON.stringify(cnt) + ' vs ' + JSON.stringify(tv) + ' / targets / owners');
  // (7) the evidence gaps are never labelled bugs
  claim('R3_NO_BUG_LABEL', !/\b[Bb]ugs?\b|缺陷/.test(rd('EVIDENCE-TRIAGE.csv') || ''), 'EVIDENCE-TRIAGE.csv labels a gap as a bug');
}

function verifyCombined(rootArg, opts) {
  opts = opts || {};
  const lines = []; const problems = [];
  const bad = (code, detail) => { problems.push({ code, detail }); lines.push('REFUSED ' + code + ' ' + detail); };
  const root = path.resolve(rootArg);
  let version = null; let dbVerify = null; let lfBaseline = 'UNKNOWN';
  const finish = () => {
    const ok = problems.length === 0;
    lines.push('LF_BASELINE ' + lfBaseline);
    lines.push('COMBINED VERIFY ' + (ok ? 'PASS' : 'REFUSED') + ' problems=' + problems.length + (problems.length ? ' codes=' + [...new Set(problems.map((p) => p.code))].join(',') : ''));
    return { ok, problems, lines, version, lfBaseline, dbVerify };
  };
  let st; try { st = fs.lstatSync(root); } catch (e) { bad('ROOT_MISSING', root); return finish(); }
  if (st.isSymbolicLink() || !st.isDirectory()) { bad('ROOT_NOT_PLAIN_DIR', root); return finish(); }

  // top level
  const top = fs.readdirSync(root);
  for (const n of top) if (!ROOT_FILES.includes(n) && !ROOT_DIRS.includes(n)) bad('EXTRA', n);
  for (const n of ROOT_FILES.concat(ROOT_DIRS)) if (!top.includes(n)) bad('MISSING', n);
  if (problems.length) return finish();
  for (const n of ROOT_FILES) { const s = fs.lstatSync(path.join(root, n)); if (s.isSymbolicLink() || !s.isFile()) bad('REPARSE_POINT', n); }
  for (const n of ROOT_DIRS) { const s = fs.lstatSync(path.join(root, n)); if (s.isSymbolicLink() || !s.isDirectory()) bad('REPARSE_POINT', n); }
  if (problems.length) return finish();

  const manBuf = fs.readFileSync(path.join(root, 'COMBINED-MANIFEST.csv'));
  try { version = JSON.parse(fs.readFileSync(path.join(root, 'COMBINED-VERSION.json'), 'utf8')); } catch (e) { bad('VERSION_UNREADABLE', e.message); return finish(); }
  if (version.label !== LABEL || version.tool !== 'km-dbpkg-combined') bad('VERSION_LABEL', 'tool / label (' + LABEL + ') missing');
  if (version.manifest_sha256 !== sha(manBuf)) bad('MANIFEST_DRIFT', 'COMBINED-MANIFEST.csv sha256 ' + sha(manBuf).slice(0, 16) + ' != COMBINED-VERSION.json ' + String(version.manifest_sha256).slice(0, 16));
  if (opts.expectManifestSha && opts.expectManifestSha !== sha(manBuf)) bad('MANIFEST_PIN_MISMATCH', 'COMBINED-MANIFEST.csv sha256 ' + sha(manBuf).slice(0, 16) + ' != --expect-manifest-sha ' + String(opts.expectManifestSha).slice(0, 16));
  if (problems.length) return finish();

  // manifest rows
  const mt = parseCsv(manBuf.toString('utf8'));
  if ((mt[0] || []).join(',') !== MANIFEST_HEADER) { bad('MANIFEST_HEADER', (mt[0] || []).join(',')); return finish(); }
  const rows = new Map();
  for (const r of mt.slice(1)) {
    if (r.length < 4) continue;
    const p = r[0]; const pr = relProblem(p);
    if (pr) { bad('ROW_' + pr, JSON.stringify(p)); continue; }
    if (BAD_NAME.test(p)) { bad('RESTRICTED_NAME', p + ' (not opened)'); continue; }
    if (rows.has(p)) { bad('ROW_DUPLICATE', p); continue; }
    if (!/^[0-9a-f]{64}$/.test(r[1]) || !/^\d+$/.test(r[2])) { bad('ROW_MALFORMED', p); continue; }
    // r3: + owner/<file>, shared-evidence/<file>, shared-evidence/bc/<file>, the r3 root files
    if (!/^(lf-pack\/|owner\/[^/]+$|shared-evidence\/(bc\/)?[^/]+$|START-HERE\.md$|FILE-LISTS\.md$|EVIDENCE-MAP\.csv$|OWNER-START\.md$|ACE-REPLY-FORM\.md$|ACE-REPLY\.csv$|BC-ENGINEERING-STATUS\.md$|EVIDENCE-TRIAGE\.csv$|verify-combined\.cjs$|run-combined\.cjs$|db-structure\/(PACK-MANIFEST\.csv|README-zh\.md|VERSION\.json)$)/.test(p)) { bad('ROW_OUTSIDE_SCOPE', p); continue; }
    rows.set(p, { sha: r[1], bytes: Number(r[2]), component: r[3] });
  }
  if (version.files_in_manifest !== rows.size) bad('VERSION_FILE_COUNT', 'COMBINED-VERSION.json files_in_manifest ' + version.files_in_manifest + ' != rows ' + rows.size);
  if (problems.length) return finish();

  // extra files in lf-pack (explicit single-level listing of the two directories the rows imply)
  // r3: generic version of the lf-pack check. Every directory implied by the rows (at most two levels below an explicit dir) is
  // listed ONE level (no walk); a child that is neither a row file nor an implied sub-directory is EXTRA.
  const kids = new Map(); for (const d of EXPLICIT_DIRS) kids.set(d, new Set());
  for (const p of rows.keys()) {
    const seg = p.split('/'); if (!EXPLICIT_DIRS.includes(seg[0])) continue;
    if (seg.length > 3) { bad('ROW_OUTSIDE_SCOPE', p); continue; }
    for (let k = 1; k < seg.length; k++) { const dir = seg.slice(0, k).join('/'); if (!kids.has(dir)) kids.set(dir, new Set()); kids.get(dir).add(seg[k]); }
  }
  for (const [d, ks] of kids) {
    const abs = path.join(root, ...d.split('/'));
    let s; try { s = fs.lstatSync(abs); } catch (e) { bad('MISSING_DIR', d); continue; }
    if (s.isSymbolicLink() || !s.isDirectory()) { bad('REPARSE_POINT', d); continue; }
    for (const n of fs.readdirSync(abs)) if (!ks.has(n)) bad('EXTRA', d + '/' + n);
  }
  const texts = new Map(); // portable path -> text, for the scans
  let ok = 0;
  for (const [p, r] of rows) {
    const abs = path.join(root, ...p.split('/'));
    let ls; try { ls = fs.lstatSync(abs); } catch (e) { bad('MISSING', p); continue; }
    if (ls.isSymbolicLink() || !ls.isFile()) { bad('REPARSE_POINT', p); continue; }
    const buf = fs.readFileSync(abs);
    if (buf.length !== r.bytes || sha(buf) !== r.sha) { bad('HASH_DRIFT', p + ' sha256 ' + sha(buf).slice(0, 16) + ' / ' + buf.length + ' B != ' + r.sha.slice(0, 16) + ' / ' + r.bytes + ' B'); continue; }
    ok++;
    if (TEXT_EXT.test(p)) texts.set(p, buf.toString('utf8'));
  }
  lines.push('COMBINED READBACK rows=' + rows.size + ' match=' + ok);
  if (problems.length) return finish();

  // db-structure pack: its own verifier (the one inside the pack), pinned to COMBINED-VERSION
  const dbDir = path.join(root, 'db-structure');
  const vrel = ['db-structure', 'files', 'phase2-local', 'tools', 'dbpkg', 'verify.cjs'];
  try {
    const { verifyPack } = require(path.join(root, ...vrel));
    dbVerify = verifyPack(dbDir);
    for (const l of dbVerify.lines) lines.push('[db-structure] ' + l);
    if (!dbVerify.ok) bad('DB_PACK_VERIFY_FAILED', dbVerify.summary.codes.join(','));
  } catch (e) { bad('DB_PACK_VERIFIER_UNAVAILABLE', e.message); return finish(); }
  const dbManSha = rows.has('db-structure/PACK-MANIFEST.csv') ? rows.get('db-structure/PACK-MANIFEST.csv').sha : null;
  if (!version.db || version.db.pack_manifest_sha256 !== dbManSha) bad('DB_PACK_PIN', 'db-structure/PACK-MANIFEST.csv sha256 differs from COMBINED-VERSION.json db.pack_manifest_sha256');
  if (dbVerify && dbVerify.version && (dbVerify.version.pack_manifest_sha256 !== (version.db || {}).pack_manifest_sha256 || dbVerify.version.files !== (version.db || {}).files)) bad('DB_PACK_PIN', 'db pack VERSION.json (files / PACK-MANIFEST sha256) differs from COMBINED-VERSION.json');
  if (problems.length) return finish();

  // share scan: lf-pack + root text + db pack files named by its PACK-MANIFEST (explicit list, no folder walk)
  const counters = { hits: 0, reviewed: 0 };
  for (const [p, t] of texts) scanText(p, t, problems, counters);
  let dbFilesScanned = 0;
  const pm = parseCsv(fs.readFileSync(path.join(dbDir, 'PACK-MANIFEST.csv'), 'utf8')).slice(1).filter((r) => r.length >= 3);
  for (const r of pm) {
    const label = 'db-structure/files/' + r[0];
    if (BAD_NAME.test(label)) { bad('SHARE_SCAN_BAD_NAME', label); continue; }
    if (!TEXT_EXT.test(r[0])) continue;
    scanText(label, fs.readFileSync(path.join(dbDir, 'files', ...r[0].split('/')), 'utf8'), problems, counters); dbFilesScanned++;
  }
  lines.push('SHARE-SCAN files=' + (texts.size + dbFilesScanned) + ' hits=' + counters.hits + ' reviewed_non_private=' + counters.reviewed);

  // evidence map
  const mapText = texts.get('EVIDENCE-MAP.csv');
  const mt2 = parseCsv(mapText); let inPack = 0; let gap = 0; const listed = new Set();
  if ((mt2[0] || []).join(',') !== MAP_HEADER) bad('EVIDENCE_MAP_HEADER', (mt2[0] || []).join(','));
  else {
    for (const r of mt2.slice(1)) {
      if (r.length < 7) continue;
      listed.add(r[0]);
      if (r[4] === 'IN_PACK') { inPack++; const pp = r[5]; const pr = relProblem(pp.replace(/\/$/, '')); const exists = !pr && (rows.has(pp) || [...rows.keys()].some((k) => k.startsWith(pp.endsWith('/') ? pp : pp + '/')) || (pp.startsWith('db-structure/files/') && dbFilesHas(pm, pp))); if (!exists) bad('EVIDENCE_MAP_TARGET_MISSING', r[0] + ' -> ' + pp); }
      else if (r[4] === 'GAP') { gap++; if (r[5]) bad('EVIDENCE_MAP_GAP_HAS_PATH', r[0]); if (!r[6]) bad('EVIDENCE_MAP_GAP_NO_REASON', r[0]); }
      else bad('EVIDENCE_MAP_STATUS', r[0] + ' ' + r[4]);
    }
    for (const [p, t] of texts) { if (!p.startsWith('lf-pack/') && p !== 'START-HERE.md') continue; for (const tok of new Set(pointerTokens(t))) if (!listed.has(tok)) bad('UNLISTED_POINTER', tok + ' in ' + p); }
    lines.push('EVIDENCE-MAP pointers=' + (mt2.length - 1) + ' IN_PACK=' + inPack + ' GAP=' + gap);
  }

  // claims
  checkClaims(root, version.expect || {}, problems, lines);

  // LF baseline vs the db pack actually present
  const baseTxt = texts.get('lf-pack/BASELINE.md') || '';
  lfBaseline = baseTxt.includes(dbManSha || 'no-sha') ? 'MATCH' : 'STALE (lf-pack/BASELINE.md names another db PACK-MANIFEST sha256 than db-structure/; regenerate the text pack before calling them one version; db-structure/ ' + String(dbManSha).slice(0, 16) + ')';
  return finish();
}
function dbFilesHas(pm, pp) { const rel = pp.replace(/^db-structure\/files\//, '').replace(/\/$/, ''); return pm.some((r) => r[0] === rel || r[0].startsWith(rel + '/')); }

module.exports = { verifyCombined, parseCsv, csvCell, sha, RX, BAD_NAME, POINTER_RX, pointerTokens, ROOT_FILES, ROOT_DIRS, LABEL, MANIFEST_HEADER, MAP_HEADER, TRIAGE_HEADER, BOM, TEXT_EXT, REVIEWED };

if (require.main === module) {
  const av = process.argv.slice(2); const o = {};
  for (let i = 0; i < av.length; i++) { if (!['--root', '--expect-manifest-sha'].includes(av[i]) || i + 1 >= av.length) { console.error('usage: node verify-combined.cjs --root <dir> [--expect-manifest-sha <64 hex>]'); process.exit(2); } o[av[i].slice(2)] = av[++i]; }
  if (!o.root) { console.error('usage: node verify-combined.cjs --root <dir> [--expect-manifest-sha <64 hex>]'); process.exit(2); }
  if (o['expect-manifest-sha'] && !/^[0-9a-f]{64}$/.test(o['expect-manifest-sha'])) { console.error('ARG --expect-manifest-sha must be 64 hex'); process.exit(2); }
  const r = verifyCombined(o.root, { expectManifestSha: o['expect-manifest-sha'] });
  for (const l of r.lines) console.log(l);
  process.exit(r.ok ? 0 : 1);
}
