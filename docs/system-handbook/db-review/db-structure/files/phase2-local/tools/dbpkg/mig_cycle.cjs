#!/usr/bin/env node
'use strict';
/*
 * mig_cycle.cjs - lane LD, round l (2026-12-21): dbpkg suite PK1. CANDIDATE ONLY, NOT SHARED (僅候選、未外傳).
 * Structure reproduction of EVERY migration on a disposable synthetic DB, runnable from a dbpkg pack (or the work tree):
 *   MC1 UP every migration in persist/tests/world.ts migrationPlan order (one transaction each + audit.schema_migrations row);
 *       inside a pack the plan must equal VERSION.json migrations exactly (ids, up / down sha256)
 *   MC2 catalog counts (tables / views / matviews / functions / schemas) + catalog fingerprint; reference counts are asserted
 *       for a KNOWN migration digest or --expect-tables / --expect-views, otherwise the scenario is SKIP (never PASS)
 *   MC3 full DOWN in reverse order, then C's t00_helpers.sql + t90_after_full_down.sql (database empty again)
 *   MC4 re-UP everything: the same catalog fingerprint and counts as MC2
 *
 *   node mig_cycle.cjs --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --log-dir <abs dir>
 *        [--port <56060..56079 | 55432>] [--timeout-ms <n, default 900000>] [--expect-tables <n> --expect-views <n>]
 *
 * Own disposable PostgreSQL only through tools/pg/pg-disposable.cjs (127.0.0.1, new run dir under --pg-root, never hard-coded),
 * own port guard, the exact data-dir PREFLIGHT copied from persist/tests/ship_confirm_harness.cjs (hex of
 * textsend(data_directory) + tools/pg/server-path.cjs matchServerDataDir), PostgreSQL 17.12 required, the database dropped,
 * server stopped, PID / port / run dir checked; a cleanup failure is a FAIL. No rows other than the migrations' own seed
 * rows, no Live data, no network beyond 127.0.0.1.
 * Prints "SUMMARY steps=N failed=M scenarios pass=P fail=F skip=S" and "# dbpkg_mig_cycle total N pass N fail N".
 * Exit 0 only on a full pass (no failed step, no failed or skipped scenario); 1 otherwise; 2 on usage.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const LOCAL = path.resolve(__dirname, '..', '..');
const KMSP = require('../pg/server-path.cjs');
const LIB = require('./lib.cjs');
const LAUNCHER = path.join(LOCAL, 'tools', 'pg', 'pg-disposable.cjs');
const C_DB = path.join(LOCAL, 'db');
const MARKER = 'KM_PHASE2_DISPOSABLE_PG_RUN.json'; // the launcher's run marker (same constant as the persist suites)
const PORT_LO = 56060, PORT_HI = 56079;
const NL = String.fromCharCode(10);

// Reference counts per migration digest (sha256 over "id up_sha256 down_sha256" lines, as in dbpkg VERSION.json).
// Filled only from a measured run on that exact migration set; an unknown digest is never assumed.
const KNOWN = {};

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!['--pg-bin', '--pg-root', '--port', '--log-dir', '--timeout-ms', '--expect-tables', '--expect-views'].includes(k) || i + 1 >= argv.length) throw new Error('ARG_INVALID ' + k);
    o[k.slice(2)] = argv[++i];
  }
  for (const k of ['pg-bin', 'pg-root', 'log-dir']) if (!o[k] || !path.isAbsolute(o[k])) throw new Error('ARG --' + k + ' must be absolute');
  if (!/pg-test/.test(o['pg-root'])) throw new Error('ARG --pg-root must be the pg-test root');
  const port = o.port === undefined ? PORT_LO : Number(o.port);
  if (!Number.isInteger(port) || !(port === 55432 || (port >= PORT_LO && port <= PORT_HI))) throw new Error('ARG --port must be ' + PORT_LO + '..' + PORT_HI + ' (dbpkg slot) or 55432 (integrator)');
  o.port = port;
  o.timeout = o['timeout-ms'] ? Number(o['timeout-ms']) : 900000;
  if (!Number.isInteger(o.timeout) || o.timeout < 10000) throw new Error('ARG --timeout-ms invalid');
  if ((o['expect-tables'] === undefined) !== (o['expect-views'] === undefined)) throw new Error('ARG --expect-tables and --expect-views go together');
  if (o['expect-tables'] !== undefined && !(/^\d+$/.test(o['expect-tables']) && /^\d+$/.test(o['expect-views']))) throw new Error('ARG --expect-* must be integers');
  return o;
}
let args;
try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error('REFUSE ' + e.message); process.exit(2); }

const t0 = Date.now();
const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 17);
fs.mkdirSync(args['log-dir'], { recursive: true });
const logFile = path.join(args['log-dir'], 'mig_cycle.' + stamp + '.log');
function log(s) { const l = '[' + new Date().toISOString() + '] ' + s; console.log(l); fs.appendFileSync(logFile, l + NL); }
const psqlPath = path.join(args['pg-bin'], process.platform === 'win32' ? 'psql.exe' : 'psql');
const nowhere = path.join(args['pg-bin'], '__km_no_such_pg_file__');
const systemRoot = LIB.systemRootDir();
const psqlEnv = { PGCLIENTENCODING: 'UTF8', PGPASSFILE: nowhere, PGSERVICEFILE: nowhere, PGSYSCONFDIR: nowhere, LC_ALL: 'C', LANG: 'C' }; if (systemRoot) psqlEnv.SystemRoot = systemRoot;
const childEnv = { TZ: 'Asia/Taipei' }; if (systemRoot) childEnv.SystemRoot = systemRoot;

const steps = []; const scen = {};
function step(name, status, detail, sc) { steps.push({ name, status, detail: detail || '' }); if (sc) { const s = scen[sc] || (scen[sc] = { fail: 0, skip: 0, pass: 0 }); s[status === 'PASS' ? 'pass' : status === 'SKIP' ? 'skip' : 'fail']++; } log((status === 'PASS' ? 'PASS ' : status + ' ') + name + (detail ? '  ' + detail : '')); }
function psql(url, parts, single) {
  const argv = ['-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url];
  if (single) argv.push('-1');
  for (const p of parts) argv.push(p[0], p[1]);
  const r = spawnSync(psqlPath, argv, { env: psqlEnv, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { ok: r.status === 0 && !r.error, out: (r.stdout || '') + (r.stderr || '') };
}
function qa(url, sql) {
  const r = spawnSync(psqlPath, ['-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', url, '-f', '-'], { env: psqlEnv, input: Buffer.from(sql, 'utf8'), stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { ok: r.status === 0 && !r.error, out: ((r.stdout || '') + (r.stderr || '')).trim() };
}
function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }
function pidAlive(pid) {
  if (!pid) return false;
  const r = spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, env: childEnv });
  return new RegExp('"' + pid + '"').test(r.stdout || '');
}
function postmasterPid(dataDir) { try { return Number(fs.readFileSync(path.join(dataDir, 'postmaster.pid'), 'utf8').split(/\r?\n/)[0]); } catch (e) { return 0; } }
const errLines = (out) => out.trim().split(NL).filter((l) => /ERROR/.test(l)).join(' ').slice(0, 600);
function deadline() { if (Date.now() - t0 > args.timeout) throw new Error('TIMEOUT overall ' + args.timeout + ' ms'); }

const state = { run: null, data: null, adminUrl: null, version: null, started: false, pids: new Set(), dbs: [], rootBefore: null };
function rootEntries() { try { return fs.readdirSync(args['pg-root']).sort(); } catch (e) { return ['(unreadable ' + e.code + ')']; } }
function portListening() {
  const ls = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true, env: childEnv });
  return (ls.stdout || '').split(/\r?\n/).filter((l) => l.indexOf(':' + args.port + ' ') >= 0 && /LISTEN/i.test(l));
}
function startPg() {
  const busy = portListening();
  if (busy.length) { step('PORT GUARD ' + args.port + ' free before start', 'FAIL', busy.join(' | ')); throw new Error('PORT_BUSY'); }
  step('PORT GUARD ' + args.port + ' free before start', 'PASS', '');
  state.rootBefore = rootEntries();
  const r = spawnSync(process.execPath, [LAUNCHER, 'start', '--bin', args['pg-bin'], '--root', args['pg-root'], '--port', String(args.port)], { encoding: 'utf8', env: childEnv, windowsHide: true, timeout: 180000 });
  const out = (r.stdout || '').trim();
  log('launcher start exit=' + r.status + ' stdout=' + out + (r.stderr ? ' stderr=' + r.stderr.trim() : ''));
  const m = out.split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).pop();
  if (r.status !== 0 || !m || !m.ok) throw new Error('PG_START_FAILED');
  state.run = m.run; state.adminUrl = m.url; state.version = m.version; state.started = true;
  const meta = JSON.parse(fs.readFileSync(path.join(state.run, MARKER), 'utf8'));
  state.data = meta.data;
  state.pids.add(postmasterPid(state.data));
  log('RECORD pg_version="' + state.version + '" port=' + args.port + ' run_dir="' + state.run + '" admin_url=' + state.adminUrl + ' postmaster_pid=' + postmasterPid(state.data));
}
function stopPg() {
  if (!state.started) return;
  for (const name of state.dbs.slice()) dropDb(name);
  const lastPid = postmasterPid(state.data);
  log('RECORD before stop: pg_version="' + state.version + '" port=' + args.port + ' run_dir="' + state.run + '" postmaster_pid=' + lastPid);
  const r = spawnSync(process.execPath, [LAUNCHER, 'stop', '--bin', args['pg-bin'], '--run', state.run, '--port', String(args.port)], { encoding: 'utf8', env: childEnv, windowsHide: true, timeout: 180000 });
  log('launcher stop exit=' + r.status + ' out=' + ((r.stdout || '') + (r.stderr || '')).trim().replace(/\s+/g, ' '));
  state.started = false;
  const alive = [...state.pids].filter((p) => pidAlive(p));
  const runGone = !fs.existsSync(state.run);
  step('CLEANUP pg stopped + run dir removed', r.status === 0 && runGone && alive.length === 0 ? 'PASS' : 'FAIL',
    'postmaster pids seen ' + [...state.pids].join(',') + ' (last ' + lastPid + '), still alive: [' + alive.join(',') + '], run dir removed=' + runGone);
  const listening = portListening();
  step('CLEANUP port ' + args.port + ' not listening', listening.length === 0 ? 'PASS' : 'FAIL', listening.join(' | '));
  const after = rootEntries();
  const mine = after.filter((x) => state.rootBefore.indexOf(x) < 0 && state.run && path.basename(state.run) === x);
  step('CLEANUP pg-test root left as found (no entry of this run remains)', mine.length === 0 ? 'PASS' : 'FAIL', 'before [' + state.rootBefore.join(', ') + '] after [' + after.join(', ') + ']');
}
function createDb(name) {
  const cd = psql(state.adminUrl, [['-c', 'CREATE DATABASE ' + name], ['-c', 'COMMENT ON DATABASE ' + name + " IS 'KM_DISPOSABLE_SYNTHETIC_ONLY'"]]);
  step('CREATE DATABASE ' + name, cd.ok ? 'PASS' : 'FAIL', cd.ok ? '' : cd.out.trim());
  if (!cd.ok) return null;
  state.dbs.push(name);
  const u = new URL(state.adminUrl); u.pathname = '/' + name; return u.toString();
}
function dropDb(name) {
  const d = psql(state.adminUrl, [['-c', 'DROP DATABASE ' + name + ' WITH (FORCE)']]);
  step('DROP DATABASE ' + name, d.ok ? 'PASS' : 'FAIL', d.ok ? '' : d.out.trim());
  if (d.ok) state.dbs = state.dbs.filter((x) => x !== name);
}

const NSX = "n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND n.nspname NOT LIKE 'pg^_%' ESCAPE '^'";
const COUNTS = "SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE " + NSX + " AND c.relkind IN ('r', 'p') AND NOT c.relispartition)" +
  " || '/' || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE " + NSX + " AND c.relkind = 'v')" +
  " || '/' || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE " + NSX + " AND c.relkind = 'm')" +
  " || '/' || (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE " + NSX + " AND p.prokind IN ('f', 'p'))" +
  " || '/' || (SELECT count(*) FROM pg_namespace n WHERE " + NSX + " AND n.nspname <> 'public')";
// same object classes as persist/tests/r_d2_gate.test.cjs FINGERPRINT (columns, constraints, views, functions, triggers, indexes, schemas)
const FINGERPRINT = "SELECT md5(coalesce(string_agg(x, chr(10) ORDER BY x), '')) || ':' || count(*) FROM (" +
  " SELECT 'C:' || table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '') AS x" +
  "   FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema') AND table_schema NOT LIKE 'pg^_%' ESCAPE '^'" +
  " UNION ALL SELECT 'K:' || c.conrelid::regclass::text || '.' || c.conname || ':' || pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg^_%' ESCAPE '^'" +
  " UNION ALL SELECT 'V:' || schemaname || '.' || viewname || ':' || md5(definition) FROM pg_views WHERE schemaname NOT IN ('pg_catalog', 'information_schema')" +
  " UNION ALL SELECT 'F:' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(pg_get_functiondef(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg^_%' ESCAPE '^' AND p.prokind IN ('f', 'p')" +
  " UNION ALL SELECT 'T:' || t.tgrelid::regclass::text || '.' || t.tgname || ':' || md5(pg_get_triggerdef(t.oid)) FROM pg_trigger t WHERE NOT t.tgisinternal" +
  " UNION ALL SELECT 'I:' || schemaname || '.' || indexname || ':' || md5(indexdef) FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema')" +
  " UNION ALL SELECT 'S:' || nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public', 'pg_toast') AND nspname NOT LIKE 'pg^_%' ESCAPE '^') s";

function up(url, s) { return psql(url, [['-f', s.up], ['-c', "INSERT INTO audit.schema_migrations (migration_id, file_sha256) VALUES ('" + s.id + "', '" + sha256File(s.up) + "')"]], true); }
function down(url, s) { return psql(url, [['-c', "DELETE FROM audit.schema_migrations WHERE migration_id = '" + s.id + "'"], ['-f', s.down]], true); }
function upAll(url, plan, sc, tag) {
  for (const s of plan) { deadline(); const r = up(url, s); if (!r.ok) { step(tag + ' UP ' + s.id, 'FAIL', errLines(r.out) || r.out.trim().slice(0, 600), sc); return false; } }
  step(tag + ' UP ' + plan.length + ' migrations in plan order (' + plan[0].id + ' .. ' + plan[plan.length - 1].id + ')', 'PASS', '', sc);
  return true;
}

async function main() {
  log('mig_cycle ' + stamp + ' node ' + process.version + ' launcher sha256 ' + sha256File(LAUNCHER) + ' self sha256 ' + sha256File(__filename));
  // ---- plan (the same function every migration suite uses) + pack cross-check
  const Wm = await import(pathToFileURL(path.join(LOCAL, 'persist', 'tests', 'world.ts')).href);
  const plan = Wm.migrationPlan(LOCAL).up.map((s) => ({ id: s.id, up: s.up, down: s.down }));
  const rows = plan.map((s) => ({ id: s.id, up_sha256: sha256File(s.up), down_sha256: sha256File(s.down) }));
  const digest = crypto.createHash('sha256').update(rows.map((r) => r.id + ' ' + r.up_sha256 + ' ' + r.down_sha256).join('\n') + '\n', 'utf8').digest('hex');
  log('migration plan (' + plan.length + '): ' + plan.map((s) => s.id).join(', '));
  log('migration digest ' + digest);
  const packRoot = path.resolve(LOCAL, '..', '..');
  const versionFile = path.join(packRoot, 'VERSION.json');
  const inPack = path.basename(path.resolve(LOCAL, '..')) === 'files' && fs.existsSync(versionFile);
  if (inPack) {
    const V = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
    const want = (V.migrations || []).map((m) => m.id + ' ' + m.up_sha256 + ' ' + m.down_sha256).join('|');
    const got = rows.map((r) => r.id + ' ' + r.up_sha256 + ' ' + r.down_sha256).join('|');
    step('MC1 pack: migration plan == VERSION.json migrations (' + (V.migrations || []).length + ') and digest', want === got && V.migration_digest === digest ? 'PASS' : 'FAIL', 'pack digest ' + V.migration_digest, 'MC1');
  } else log('NOTE not inside a dbpkg pack: no VERSION.json cross-check (work-tree run)');

  startPg();
  const pre = psql(state.adminUrl, [['-A', '-t'], ['-c', "SELECT 'KMPRE' || chr(31) || version() || chr(31) || host(inet_server_addr()) || chr(31) || current_setting('listen_addresses') || chr(31) || encode(textsend(current_setting('data_directory')), 'hex')"]]);
  const m = pre.out.match(/KMPRE\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\r\n]*)/);
  if (!pre.ok || !m || m[2] !== '127.0.0.1' || m[3] !== '127.0.0.1' || !KMSP.matchServerDataDir(KMSP.hexField(m[4]) || Buffer.alloc(0), state.data).ok) { step('PREFLIGHT loopback + pg-test data dir', 'FAIL', pre.out.trim()); return; }
  step('PREFLIGHT loopback + pg-test data dir', 'PASS', 'server "' + m[1].trim() + '" addr ' + m[2] + ' listen_addresses ' + m[3]);
  step('PostgreSQL 17.12 (README requirement)', /PostgreSQL 17\.12\b/.test(m[1]) ? 'PASS' : 'FAIL', m[1].trim().slice(0, 80));

  const url = createDb('km_disposable_dbpkg_' + stamp.slice(0, 14));
  if (!url) return;
  // MC1 up
  if (!upAll(url, plan, 'MC1', 'MC1')) return;
  const am = qa(url, 'SELECT count(*) FROM audit.schema_migrations');
  step('MC1 audit.schema_migrations rows == plan (' + plan.length + ')', am.ok && am.out === String(plan.length) ? 'PASS' : 'FAIL', am.out, 'MC1');
  // MC2 counts + fingerprint
  const c1 = qa(url, COUNTS); const f1 = qa(url, FINGERPRINT);
  step('MC2 catalog read (tables/views/matviews/functions/schemas ' + c1.out + '; fingerprint ' + f1.out + ')', c1.ok && f1.ok ? 'PASS' : 'FAIL', c1.ok && f1.ok ? '' : c1.out + ' ' + f1.out, 'MC2');
  const [tables, views] = c1.out.split('/');
  const ref = args['expect-tables'] !== undefined ? { tables: args['expect-tables'], views: args['expect-views'], src: 'ARGS' } : (KNOWN[digest] ? Object.assign({ src: 'KNOWN digest' }, KNOWN[digest]) : null);
  if (ref) step('MC2 counts == reference (' + ref.src + ' ' + ref.tables + ' tables / ' + ref.views + ' views)', String(ref.tables) === tables && String(ref.views) === views ? 'PASS' : 'FAIL', 'measured ' + tables + ' / ' + views, 'MC2');
  else step('MC2 counts reference', 'SKIP', 'no reference counts for migration digest ' + digest.slice(0, 16) + ' (measured ' + tables + ' tables / ' + views + ' views): NOT a full pass; supply --expect-tables / --expect-views from a reviewed run', 'MC2');
  // MC3 full down + C's t90
  deadline();
  for (const s of plan.slice().reverse()) { const r = down(url, s); if (!r.ok) { step('MC3 DOWN ' + s.id, 'FAIL', errLines(r.out) || r.out.trim().slice(0, 600), 'MC3'); return; } }
  step('MC3 DOWN ' + plan.length + ' migrations in reverse order', 'PASS', '', 'MC3');
  const t = psql(url, [['-f', path.join(C_DB, 'tests', 't00_helpers.sql')], ['-f', path.join(C_DB, 'tests', 't90_after_full_down.sql')]]);
  const passes = (t.out.match(/PASS: /g) || []).length;
  step("MC3 database empty after full DOWN (C's t90, " + passes + ' assertions)', t.ok && passes === 3 ? 'PASS' : 'FAIL', t.ok ? '' : t.out.trim().slice(0, 600), 'MC3');
  // MC4 re-up
  if (!upAll(url, plan, 'MC4', 'MC4 re-')) return;
  const c2 = qa(url, COUNTS); const f2 = qa(url, FINGERPRINT);
  step('MC4 re-UP catalog identical to MC2 (fingerprint + counts)', c2.ok && f2.ok && f2.out === f1.out && c2.out === c1.out ? 'PASS' : 'FAIL', 'fingerprint ' + f2.out + ' counts ' + c2.out, 'MC4');
  log('RESULT counts=' + c1.out + ' fingerprint=' + f1.out + ' migration_digest=' + digest + ' in_pack=' + inPack);
}

main().catch((e) => { step('UNEXPECTED ' + (e && e.message ? e.message : String(e)), 'FAIL', String(e && e.stack || '').slice(0, 800)); }).finally(() => {
  try { stopPg(); } catch (e) { step('CLEANUP exception', 'FAIL', String(e && e.message)); }
  const failed = steps.filter((s) => s.status === 'FAIL').length;
  const ids = ['MC1', 'MC2', 'MC3', 'MC4'];
  const sp = ids.filter((i) => scen[i] && scen[i].fail === 0 && scen[i].skip === 0 && scen[i].pass > 0).length;
  const sf = ids.filter((i) => !scen[i] || scen[i].fail > 0).length;
  const ss = ids.filter((i) => scen[i] && scen[i].fail === 0 && scen[i].skip > 0).length;
  const total = steps.length; const pass = steps.filter((s) => s.status === 'PASS').length;
  const summary = { suite: 'dbpkg_mig_cycle', stamp, port: args.port, pg_version: state.version, steps: total, failed, scenarios: { pass: sp, fail: sf, skip: ss }, log: logFile };
  fs.writeFileSync(path.join(args['log-dir'], 'mig_cycle.' + stamp + '.summary.json'), JSON.stringify(summary, null, 2) + NL);
  log('SUMMARY steps=' + total + ' failed=' + failed + ' scenarios pass=' + sp + ' fail=' + sf + ' skip=' + ss);
  log('# dbpkg_mig_cycle total ' + total + ' pass ' + pass + ' fail ' + (total - pass));
  process.exitCode = failed === 0 && sf === 0 && ss === 0 ? 0 : 1;
});
