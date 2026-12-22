#!/usr/bin/env node
'use strict';
// dbpkg run_combined (lane MC2, round m). CANDIDATE ONLY, NOT SHARED (候選，未核准不外傳).
// The ONE command of the portable combined layout (copied to its root as run-combined.cjs): verify the whole layout, then run the db pack's
// suites ONE AT A TIME through the pack's own pack_runner.cjs. Uses only relative paths inside the layout.
//
//   node run-combined.cjs --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --log-dir <abs dir outside the layout>
//        [--suites PK1,P1,...] [--port-map PK1=56060,P1=56061] [--expect-manifest-sha <64 hex>] [--timeout-ms <n>] [--verify-only]
//
// Order = the db pack VERSION.json suite order. Default ports = the pack's default ports. A FAIL / REFUSED / failed cleanup STOPS the
// run (nothing after it is started, its database directory is kept by the pack runner for inspection). SKIP / UNRUN do not stop, and
// are never PASS. Exit: 0 every selected suite PASS; 1 a suite FAILED or was REFUSED (stopped); 2 usage / layout refused; 3 no failure but
// at least one SKIP / UNRUN. NOT_RUN items (GS parity, tsc, manual M1-M4) are listed, never counted as PASS.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const HERE = path.resolve(__dirname);
// in the portable layout the verifier is named verify-combined.cjs; in the work tree it is verify_combined.cjs
const { verifyCombined } = require(fs.existsSync(path.join(HERE, 'verify-combined.cjs')) ? './verify-combined.cjs' : './verify_combined.cjs');
const USAGE = 'usage: node run-combined.cjs --pg-bin <abs> --pg-root <abs pg-test> --log-dir <abs outside the layout> [--suites A,B] [--port-map A=1,B=2] [--expect-manifest-sha <hex>] [--timeout-ms <n>] [--verify-only]';
const A = {}; let verifyOnly = false;
{ const av = process.argv.slice(2); for (let i = 0; i < av.length; i++) { if (av[i] === '--verify-only') { verifyOnly = true; continue; } if (!['--pg-bin', '--pg-root', '--log-dir', '--suites', '--port-map', '--expect-manifest-sha', '--timeout-ms'].includes(av[i]) || i + 1 >= av.length) { console.error('ARG_INVALID ' + av[i] + '\n' + USAGE); process.exit(2); } A[av[i].slice(2)] = av[++i]; } }
if (A['expect-manifest-sha'] && !/^[0-9a-f]{64}$/.test(A['expect-manifest-sha'])) { console.error('ARG --expect-manifest-sha must be 64 hex'); process.exit(2); }

const V = verifyCombined(HERE, { expectManifestSha: A['expect-manifest-sha'] });
for (const l of V.lines) console.log(l);
if (!V.ok) { console.log('RUN-COMBINED REFUSED layout verify failed; no database started'); process.exit(2); }
if (verifyOnly) { console.log('RUN-COMBINED verify-only PASS'); process.exit(0); }

for (const k of ['pg-bin', 'pg-root', 'log-dir']) if (!A[k] || !path.isAbsolute(A[k])) { console.error('ARG --' + k + ' must be absolute\n' + USAGE); process.exit(2); }
if (!/pg-test/.test(A['pg-root'])) { console.error('ARG --pg-root must be a pg-test root'); process.exit(2); }
const logRoot = path.resolve(A['log-dir']);
const rel = path.relative(HERE, logRoot);
if (!rel.startsWith('..') && !path.isAbsolute(rel)) { console.error('ARG --log-dir must be outside the layout (it is verified byte for byte)'); process.exit(2); }

const suites = (V.dbVerify.version.suites || []);
let selected = suites.map((s) => s.id);
if (A.suites) { selected = A.suites.split(',').map((s) => s.trim()).filter(Boolean); const bad = selected.filter((s) => !suites.some((x) => x.id === s)); if (bad.length) { console.error('ARG --suites unknown: ' + bad.join(',') + ' (known: ' + suites.map((s) => s.id).join(',') + ')'); process.exit(2); } if (new Set(selected).size !== selected.length) { console.error('ARG --suites has a duplicate'); process.exit(2); } }
const ports = {};
if (A['port-map']) for (const kv of A['port-map'].split(',')) { const m = /^([A-Za-z0-9_]+)=(\d+)$/.exec(kv.trim()); if (!m || !suites.some((s) => s.id === m[1])) { console.error('ARG --port-map bad entry ' + kv); process.exit(2); } ports[m[1]] = m[2]; }
const runner = path.join(HERE, 'db-structure', 'files', 'phase2-local', 'tools', 'dbpkg', 'pack_runner.cjs');
const results = [];
let stop = false;
for (const id of selected) {
  if (stop) { results.push({ id, status: 'NOT_STARTED', reason: 'an earlier suite failed' }); continue; }
  const s = suites.find((x) => x.id === id);
  const port = ports[id] || String(s.default_port);
  const argv = [runner, '--suite', id, '--pg-bin', A['pg-bin'], '--pg-root', A['pg-root'], '--port', port, '--log-dir', path.join(logRoot, id)];
  if (A['timeout-ms']) argv.push('--timeout-ms', A['timeout-ms']);
  console.log('===== RUN suite ' + id + ' port ' + port);
  const r = spawnSync(process.execPath, argv, { cwd: HERE, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const text = (r.stdout || '') + (r.stderr ? '\n--- stderr ---\n' + r.stderr : '');
  process.stdout.write(text.endsWith('\n') ? text : text + '\n');
  const m = /PACK-RESULT suite=\S+ status=(\w+) reason=(.*)/.exec(r.stdout || '');
  const status = m ? m[1] : 'FAIL'; const reason = m ? m[2] : 'no PACK-RESULT line (exit ' + r.status + ')';
  results.push({ id, status, reason, port });
  if (status === 'FAIL' || status === 'REFUSED') stop = true;
}
console.log('===== RUN-COMBINED SUMMARY (never merge with earlier runs; NOT_RUN items are not listed as PASS)');
for (const r of results) console.log('SUITE ' + r.id + ' ' + r.status + (r.port ? ' port ' + r.port : '') + ' ' + r.reason);
for (const n of V.dbVerify.version.not_run || []) console.log('NOT_RUN ' + n.id + ' ' + n.reason);
const counts = {}; for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
console.log('RUN-COMBINED ' + JSON.stringify(counts));
const failed = results.some((r) => r.status === 'FAIL' || r.status === 'REFUSED');
const allPass = results.length > 0 && results.every((r) => r.status === 'PASS');
process.exit(failed ? 1 : allPass ? 0 : 3);
