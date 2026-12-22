#!/usr/bin/env node
'use strict';
// dbpkg pack runner (lane LD, round l): runs ONE suite of a dbpkg pack FROM THE PACK. CANDIDATE ONLY, NOT SHARED (僅候選、未外傳).
//
//   node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite list
//   node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite <id> --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test>
//        --port <n> --log-dir <abs dir outside the pack> [--timeout-ms <n>]
//
// 1. Refuses unless it sits at <pack>/files/phase2-local/tools/dbpkg/ next to a pack VERSION.json (never runs from a work tree).
// 2. Re-verifies the whole pack (verify.cjs: missing / extra / drift / link / restricted name): any problem => no database.
// 3. The suite must be one of the pack's profile suites; the GS-parity / typecheck items are listed as NOT_RUN, never PASS.
// 4. A suite with its own port slot is not started on a port outside that slot (UNRUN PORT_OUTSIDE_SUITE_SLOT, exit 3).
// 5. kind pg-e: node <suite> --pg-bin --pg-root --port --log-dir [--timeout-ms], cwd = <pack>/files, minimal environment.
//    kind pg-c (P1): launcher start -> run_db_tests.cjs -> launcher stop (always), as run-all does.
// Prints the suite output, then "PACK-RESULT suite=<id> status=PASS|FAIL|UNRUN reason=..." and a JSON line.
// Exit: 0 PASS, 1 FAIL, 2 usage / pack refused, 3 UNRUN.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const L = require('./lib.cjs');
const { verifyPack } = require('./verify.cjs');

const FILES = path.resolve(__dirname, '..', '..', '..');
const PACK = path.resolve(FILES, '..');
function out(s) { console.log(s); }
function finish(id, status, reason, extra) {
  out('PACK-RESULT suite=' + id + ' status=' + status + ' reason=' + reason);
  out(JSON.stringify(Object.assign({ tool: L.TOOL_ID, label: L.LABEL_ZH, suite: id, status, reason }, extra || {})));
  process.exit(status === 'PASS' ? 0 : status === 'FAIL' ? 1 : status === 'UNRUN' ? 3 : 2);
}
const A = {};
{ const av = process.argv.slice(2); for (let i = 0; i < av.length; i++) { if (!['--suite', '--pg-bin', '--pg-root', '--port', '--log-dir', '--timeout-ms'].includes(av[i]) || i + 1 >= av.length) { console.error('ARG_INVALID ' + av[i]); process.exit(2); } A[av[i].slice(2)] = av[++i]; } }
if (!A.suite) { console.error('usage: pack_runner.cjs --suite list | --suite <id> --pg-bin <abs> --pg-root <abs pg-test> --port <n> --log-dir <abs>'); process.exit(2); }

// 1. inside a pack only
if (path.basename(FILES) !== 'files' || !fs.existsSync(path.join(PACK, 'VERSION.json'))) finish(A.suite, 'REFUSED', 'NOT_INSIDE_A_PACK (' + FILES + ')');
// 2. verify first
const V = verifyPack(PACK);
for (const l of V.lines.filter((x) => !/^READBACK/.test(x) || true)) out('[verify] ' + l);
if (!V.ok) finish(A.suite, 'REFUSED', 'PACK_VERIFY_FAILED ' + V.summary.codes.join(','));
const version = V.version;
out('[pack] ' + L.LABEL_ZH + ' profile=' + version.profile + ' files=' + version.files + ' pack_manifest_sha256=' + version.pack_manifest_sha256 + ' migrations=' + version.migration_count + ' digest=' + version.migration_digest);
for (const n of version.not_run || []) out('NOT_RUN ' + n.id + ' ' + n.reason + ' - ' + n.note);
if (A.suite === 'list') { for (const s of version.suites) out('SUITE ' + s.id + ' ' + s.kind + ' ' + s.file + ' port ' + (s.slot ? s.slot[0] + '..' + s.slot[1] + ' or 55432' : '49152..65535') + ' default ' + s.default_port); process.exit(0); }

// 3. suite + args
const suite = (version.suites || []).find((s) => s.id === A.suite);
if (!suite) { const nr = (version.not_run || []).find((n) => n.id === A.suite); finish(A.suite, nr ? 'UNRUN' : 'REFUSED', nr ? 'NOT_RUN ' + nr.reason : 'NOT_IN_PROFILE ' + version.profile); }
for (const k of ['pg-bin', 'pg-root', 'log-dir']) if (!A[k] || !path.isAbsolute(A[k])) finish(suite.id, 'REFUSED', 'ARG --' + k + ' must be absolute');
if (!/pg-test/.test(A['pg-root'])) finish(suite.id, 'REFUSED', 'ARG --pg-root must be a pg-test root');
const logDir = path.resolve(A['log-dir']);
if (L.isInside(PACK, logDir)) finish(suite.id, 'REFUSED', 'ARG --log-dir must be outside the pack (the pack is verified byte for byte)');
const port = Number(A.port);
if (!Number.isInteger(port) || port < 49152 || port > 65535) finish(suite.id, 'REFUSED', 'ARG --port must be 49152..65535');
// 4. the suite's own slot
if (suite.slot && !(port === 55432 || (port >= suite.slot[0] && port <= suite.slot[1]))) finish(suite.id, 'UNRUN', 'PORT_OUTSIDE_SUITE_SLOT port ' + port + ' not in ' + suite.slot[0] + '..' + suite.slot[1] + ' (the suite itself refuses other ports; not started, no database touched)');
// round m (MC2): reviewed reference counts (e.g. PK1 --expect-tables 79 --expect-views 138) are stamped into VERSION.json by build.cjs
// (digest re-checked by verify) and forwarded here; only the two --expect-* flags with integer values, only for pg-e suites.
const fixedArgs = Array.isArray(suite.fixed_args) ? suite.fixed_args.map(String) : [];
if (fixedArgs.length) {
  const okShape = suite.kind === 'pg-e' && fixedArgs.length % 2 === 0 && fixedArgs.every((a, i) => (i % 2 === 0 ? /^--expect-(tables|views)$/.test(a) : /^\d+$/.test(a)));
  if (!okShape) finish(suite.id, 'REFUSED', 'FIXED_ARGS_INVALID ' + JSON.stringify(fixedArgs));
}
const file = path.join(FILES, ...suite.file.split('/'));
fs.mkdirSync(logDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 17);
const env = L.minimalEnv();
const runLog = path.join(logDir, 'pack-run.' + suite.id + '.' + stamp + '.log');
function run(argv, timeout) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, argv, { cwd: FILES, env, encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  const text = (r.stdout || '') + (r.stderr ? '\n--- stderr ---\n' + r.stderr : '') + (r.error ? '\n--- spawn error ---\n' + r.error.message : '');
  fs.appendFileSync(runLog, '===== node ' + argv.map((a) => path.relative(FILES, a).startsWith('..') ? a : path.relative(FILES, a)).join(' ') + ' (exit ' + r.status + ', ' + (Date.now() - t0) + ' ms)\n' + text + '\n');
  process.stdout.write(text.endsWith('\n') ? text : text + '\n');
  return { status: r.status, error: r.error, out: text };
}
const timeout = A['timeout-ms'] ? Number(A['timeout-ms']) : 900000;
const summaryOf = (t) => { const m = /SUMMARY steps=(\d+) failed=(\d+)(?: scenarios pass=(\d+) fail=(\d+) skip=(\d+))?/.exec(t); return m ? { steps: +m[1], failed: +m[2], spass: m[3] === undefined ? null : +m[3], sfail: m[4] === undefined ? null : +m[4], sskip: m[5] === undefined ? null : +m[5] } : null; };

if (suite.kind === 'pg-e') {
  const r = run([file, '--pg-bin', A['pg-bin'], '--pg-root', A['pg-root'], '--port', String(port), '--log-dir', logDir, '--timeout-ms', String(Math.max(60000, timeout - 120000))].concat(fixedArgs), timeout);
  const s = summaryOf(r.out);
  const cleanup = /PASS CLEANUP pg stopped \+ run dir removed/.test(r.out) && !/^\S*\s*FAIL[^\n]*CLEANUP/m.test(r.out);
  // round l: a suite that exits 1 ONLY because scenarios were skipped (0 failed steps / scenarios, cleanup proven) is SKIP, not FAIL
  const skipOnly = !r.error && r.status === 1 && s && s.failed === 0 && (s.sfail || 0) === 0 && (s.sskip || 0) > 0 && cleanup;
  if (skipOnly) finish(suite.id, 'SKIP', 'exit 1 only for ' + s.sskip + ' skipped scenario(s); 0 failed; cleanup PASS: NOT a full pass', { summary: s, log: runLog });
  if (r.error || r.status !== 0) finish(suite.id, 'FAIL', 'exit ' + r.status + (r.error ? ' ' + r.error.message : ''), { summary: s, log: runLog });
  if (!s) finish(suite.id, 'FAIL', 'NO_SUMMARY', { log: runLog });
  if (s.failed > 0 || (s.sfail || 0) > 0) finish(suite.id, 'FAIL', 'failed steps ' + s.failed, { summary: s, log: runLog });
  if ((s.sskip || 0) > 0) finish(suite.id, 'SKIP', 'scenarios skipped ' + s.sskip + ': NOT a full pass', { summary: s, log: runLog });
  if (!cleanup) finish(suite.id, 'FAIL', 'CLEANUP_NOT_PROVEN (no PASS CLEANUP line)', { summary: s, log: runLog });
  finish(suite.id, 'PASS', 'steps ' + s.steps + ', failed 0' + (s.spass !== null ? ', scenarios ' + s.spass + '/' + (s.spass + s.sfail + s.sskip) : '') + '; cleanup PASS', { summary: s, log: runLog });
} else if (suite.kind === 'pg-c') {
  const launcher = path.join(FILES, ...L.LAUNCHER.split('/'));
  const st = run([launcher, 'start', '--bin', A['pg-bin'], '--root', A['pg-root'], '--port', String(port)], 180000);
  const sj = st.out.split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).pop();
  if (st.status !== 0 || !sj || !sj.ok || !sj.run || !sj.url) finish(suite.id, 'FAIL', 'CLUSTER_START_FAILED exit ' + st.status, { log: runLog });
  let r = null; let stopOk = false;
  try {
    r = run([file, '--db-url', sj.url, '--i-understand-disposable', '--psql', path.join(A['pg-bin'], 'psql.exe'), '--expect-data-dir-contains', 'pg-test', '--log-dir', logDir], timeout);
  } finally {
    const sp = run([launcher, 'stop', '--bin', A['pg-bin'], '--run', sj.run], 180000);
    const pj = sp.out.split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).pop();
    stopOk = !!(sp.status === 0 && pj && pj.ok && pj.stopped && pj.removed && !fs.existsSync(sj.run));
    out((stopOk ? 'PASS' : 'FAIL') + ' CLEANUP launcher stop: run dir removed=' + !fs.existsSync(sj.run) + ' ' + JSON.stringify(pj));
  }
  const s = summaryOf(r.out);
  if (r.error || r.status !== 0) finish(suite.id, 'FAIL', 'runner exit ' + r.status, { summary: s, log: runLog });
  if (!s) finish(suite.id, 'FAIL', 'NO_SUMMARY', { log: runLog });
  if (s.failed > 0) finish(suite.id, 'FAIL', 'failed steps ' + s.failed, { summary: s, log: runLog });
  if (!stopOk) finish(suite.id, 'FAIL', 'CLUSTER_STOP_FAILED', { summary: s, log: runLog });
  finish(suite.id, 'PASS', 'steps ' + s.steps + ', failed 0; cluster stopped and run dir removed', { summary: s, log: runLog });
} else finish(suite.id, 'REFUSED', 'unknown kind ' + suite.kind);
