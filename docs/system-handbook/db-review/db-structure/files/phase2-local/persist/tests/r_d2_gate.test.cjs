#!/usr/bin/env node
'use strict';
/*
 * r_d2_gate.test.cjs - lane KD, round k (2026-12-20): migration 0033_six_d4_4b_gate. Engineering compatibility gate so that
 * the decided Owner 4B (D-U17) and RC-5 cannot be bypassed by the 4B-incompatible 0007 A-D4 options kept by 0032, plus the
 * T1 (D1 view vs RC-5) and T3 (D5 blank / trim / case vs ECMAScript) fixes. Six selections are never chosen by the code under
 * test; the suite writes synthetic selections in its own disposable databases only, and resets them to OPEN.
 *
 *   node persist/tests/r_d2_gate.test.cjs --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --log-dir <abs dir>
 *        [--port <55980..55999 | 55432>] [--timeout-ms <n, default 900000>]
 *
 * Own disposable PostgreSQL only through tools/pg/pg-disposable.cjs (127.0.0.1, new run dir under --pg-root, never hard-coded),
 * own port guard, the exact data-dir PREFLIGHT copied from ship_confirm_harness.cjs (hex of textsend(data_directory) +
 * tools/pg/server-path.cjs matchServerDataDir), every database dropped, server stopped, PID / port / run dir checked; a cleanup
 * failure is a FAIL. Synthetic rows only (r_d2_4b_fixture.cjs + r_d2_gate_fixture.cjs); no Live data, no network.
 *
 * DB A (all migrations found at run time): G00..G11. DB M (only when 0033 is in the plan): M1..M8, up / down / re-up of 0033
 *   over rows and a 4B-incompatible selection written BEFORE 0033 (kept as history), full down + C's t90.
 * Prints "SUMMARY steps=N failed=M scenarios pass=P fail=F skip=S" and "# r_d2_gate total N pass N fail N". Exit 0 only on a full pass.
 */
const KMSP = require('../../tools/pg/server-path.cjs');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const FX = require('./r_d2_4b_fixture.cjs');
const GX = require('./r_d2_gate_fixture.cjs');

const PERSIST = path.resolve(__dirname, '..');
const LOCAL = path.resolve(PERSIST, '..');
const C_DB = path.join(LOCAL, 'db');
const LAUNCHER = path.join(LOCAL, 'tools', 'pg', 'pg-disposable.cjs');
const MARKER = 'KM_PHASE2_DISPOSABLE_PG_RUN.json';
const MIG = '0033_six_d4_4b_gate';
const PORT_LO = 55980, PORT_HI = 55999;
const FLAG_OF = {
  '0012_outbox_delivery': "SET km.allow_drop_delivery_history = 'SYN_DISPOSABLE_ONLY'",
  '0015_outbox_ops': "SET km.allow_drop_delivery_history = 'SYN_DISPOSABLE_ONLY'",
  '0014_ship_draft_slice': "SET km.allow_drop_ship_slice = 'SYN_DISPOSABLE_ONLY'",
  '0017_stock_source_bridge': "SET km.allow_drop_stock_bridge = 'SYN_DISPOSABLE_ONLY'",
  '0020_cancel_release_candidate': "SET km.allow_drop_cancel_candidate = 'SYN_DISPOSABLE_ONLY'",
  '0021_ship_draft_cancel_recreate': "SET km.allow_drop_ship_recreate = 'SYN_DISPOSABLE_ONLY'",
  '0022_ship_plan_approval_epoch': "SET km.allow_drop_ship_approval = 'SYN_DISPOSABLE_ONLY'",
  '0023_ship_warehouse_flags': "SET km.allow_drop_warehouse_flags = 'SYN_DISPOSABLE_ONLY'",
  '0024_pool_writer_registry': "SET km.allow_drop_writer_registry = 'SYN_DISPOSABLE_ONLY'",
  '0025_ship_plan_approve_command': "SET km.allow_drop_ship_approve = 'SYN_DISPOSABLE_ONLY'",
  '0026_ship_confirm_dispatch': "SET km.allow_drop_ship_confirm = 'SYN_DISPOSABLE_ONLY'",
  '0027_server_stock_authority': "SET km.allow_drop_server_authority = 'SYN_DISPOSABLE_ONLY'",
  '0028_writer_handover_gate': "SET km.allow_drop_writer_handover = 'SYN_DISPOSABLE_ONLY'",
  '0029_ship_ready_cancel': "SET km.allow_drop_ship_ready_cancel = 'SYN_DISPOSABLE_ONLY'",
  '0030_opening_bootstrap': "SET km.allow_drop_opening_bootstrap = 'SYN_DISPOSABLE_ONLY'",
  '0031_stock_adjustment': "SET km.allow_drop_stock_adjust = 'SYN_DISPOSABLE_ONLY'"
};
// whole-catalog fingerprint (same object classes as reconcile_db.test.cjs / r_d2_4b.test.cjs)
const FINGERPRINT = "SELECT md5(coalesce(string_agg(x, chr(10) ORDER BY x), '')) || ':' || count(*) FROM (" +
  " SELECT 'C:' || table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '') AS x" +
  "   FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema') AND table_schema NOT LIKE 'pg^_%' ESCAPE '^'" +
  " UNION ALL SELECT 'K:' || c.conrelid::regclass::text || '.' || c.conname || ':' || pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg^_%' ESCAPE '^'" +
  " UNION ALL SELECT 'V:' || schemaname || '.' || viewname || ':' || md5(definition) FROM pg_views WHERE schemaname NOT IN ('pg_catalog', 'information_schema')" +
  " UNION ALL SELECT 'F:' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(pg_get_functiondef(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg^_%' ESCAPE '^' AND p.prokind IN ('f', 'p')" +
  " UNION ALL SELECT 'T:' || t.tgrelid::regclass::text || '.' || t.tgname || ':' || md5(pg_get_triggerdef(t.oid)) FROM pg_trigger t WHERE NOT t.tgisinternal" +
  " UNION ALL SELECT 'I:' || schemaname || '.' || indexname || ':' || md5(indexdef) FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema')" +
  " UNION ALL SELECT 'S:' || nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public', 'pg_toast') AND nspname NOT LIKE 'pg^_%' ESCAPE '^'" +
  " UNION ALL SELECT 'D:' || c.oid::regclass::text || ':' || md5(coalesce(obj_description(c.oid, 'pg_class'), '')) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'staging' AND c.relkind = 'v'" +
  " UNION ALL SELECT 'E:' || p.oid::regprocedure::text || ':' || md5(coalesce(obj_description(p.oid, 'pg_proc'), '')) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'staging') s";
const DATA_RAW = "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', batch_id, header_snapshot_id, sheet, source_row_number, column_index, coalesce(original_value, '<NULL>'), cell_kind), chr(10) ORDER BY batch_id, sheet, source_row_number, column_index) FROM raw.source_cell), ''))" +
  " || ':' || (SELECT count(*) FROM raw.source_row) || ':' || (SELECT count(*) FROM raw.import_batch) || ':' || (SELECT count(*) FROM raw.header_column)";
const DATA_SEL = "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', decision_id, coalesce(selected_option, '<NULL>'), coalesce(selected_by, '<NULL>'), coalesce(selected_at::text, '<NULL>'), coalesce(note, '<NULL>')), chr(10) ORDER BY decision_id) FROM staging.six_option_selection), ''))";
const DATA_CAT = "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', decision_id, option_code, option_status, description), chr(10) ORDER BY decision_id, option_code) FROM staging.six_option_catalog), ''))";
const OLD_D4 = ['RAW_STAGING_ONLY', 'DERIVE_FROM_LISTING'];
const D4B = 'DERIVE_FROM_LISTING_4B';
const NL = String.fromCharCode(10);
// option-text variants that must never pass as an option (whitespace incl. NBSP / U+3000, case, look-alike)
const VARIANTS = [' DERIVE_FROM_LISTING', 'derive_from_listing', 'DERIVE_FROM_LISTING ', D4B + ' ', ' ' + D4B, 'derive_from_listing_4b', 'Derive_From_Listing_4B',
  D4B + String.fromCharCode(0x00A0), String.fromCharCode(0x3000) + D4B, D4B + String.fromCharCode(9), 'RAW_STAGING_ONLY' + String.fromCharCode(0x3000), 'DER' + String.fromCharCode(0x0131) + 'VE_FROM_LISTING_4B', ''];

function namedEnv(name) { const v = process.env[name]; return typeof v === 'string' ? v : undefined; } // SystemRoot only

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!['--pg-bin', '--pg-root', '--port', '--log-dir', '--timeout-ms'].includes(k) || i + 1 >= argv.length) throw new Error('ARG_INVALID ' + k);
    o[k.slice(2)] = argv[++i];
  }
  if (!o['pg-bin'] || !path.isAbsolute(o['pg-bin'])) throw new Error('ARG --pg-bin must be absolute');
  if (!o['pg-root'] || !path.isAbsolute(o['pg-root'])) throw new Error('ARG --pg-root must be absolute');
  if (!/pg-test/.test(o['pg-root'])) throw new Error('ARG --pg-root must be the pg-test root');
  if (!o['log-dir'] || !path.isAbsolute(o['log-dir'])) throw new Error('ARG --log-dir must be absolute');
  const port = o.port === undefined ? PORT_LO : Number(o.port);
  if (!Number.isInteger(port) || !(port === 55432 || (port >= PORT_LO && port <= PORT_HI))) throw new Error('ARG --port must be ' + PORT_LO + '..' + PORT_HI + ' (r_d2_gate slot) or 55432 (integrator)');
  o.port = port;
  o.timeout = o['timeout-ms'] ? Number(o['timeout-ms']) : 900000;
  if (!Number.isInteger(o.timeout) || o.timeout < 10000) throw new Error('ARG --timeout-ms invalid');
  return o;
}
let args;
try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error('REFUSE ' + e.message); process.exit(2); }

const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 17);
const logDir = path.resolve(args['log-dir']);
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, 'r_d2_gate.' + stamp + '.log');
function log(s) { const line = '[' + new Date().toISOString() + '] ' + s; process.stdout.write(line + '\n'); fs.appendFileSync(logFile, line + '\n'); }

const psqlPath = path.join(args['pg-bin'], process.platform === 'win32' ? 'psql.exe' : 'psql');
const nowhere = path.join(args['pg-bin'], '__km_no_such_pg_file__');
const psqlEnv = { PGCLIENTENCODING: 'UTF8', PGPASSFILE: nowhere, PGSERVICEFILE: nowhere, PGSYSCONFDIR: nowhere, LC_ALL: 'C', LANG: 'C' };
const systemRoot = namedEnv('SystemRoot'); if (systemRoot) psqlEnv.SystemRoot = systemRoot;
const childEnv = { TZ: 'Asia/Taipei' }; if (systemRoot) childEnv.SystemRoot = systemRoot;

const steps = [];
function step(name, status, detail) { steps.push({ name, status, detail: detail || '' }); log((status === 'PASS' ? 'PASS ' : status + ' ') + name + (detail ? '  ' + detail : '')); }
function psql(url, parts, single) {
  const argv = ['-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url];
  if (single) argv.push('-1');
  for (const p of parts) argv.push(p[0], p[1]);
  const r = spawnSync(psqlPath, argv, { env: psqlEnv, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { ok: r.status === 0 && !r.error, out: (r.stdout || '') + (r.stderr || '') };
}
/** SQL text through stdin as UTF-8 bytes (no argv code page in between); single transaction. */
function sqlIn(url, sql) {
  const r = spawnSync(psqlPath, ['-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-1', '-d', url, '-f', '-'], { env: psqlEnv, input: Buffer.from(sql, 'utf8'), stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { ok: r.status === 0 && !r.error, out: ((r.stdout || '') + (r.stderr || '')).trim() };
}
function qa(url, sql) { return sqlIn(url, sql); }
function qj(url, sql) { const r = qa(url, "SELECT coalesce(json_agg(t), '[]'::json) FROM (" + sql + ') t'); if (!r.ok) throw new Error('QUERY_FAILED ' + r.out.slice(0, 400)); return JSON.parse(r.out); }
function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }
function pidAlive(pid) {
  if (!pid) return false;
  const r = spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, env: childEnv });
  return new RegExp('"' + pid + '"').test(r.stdout || '');
}
function postmasterPid(dataDir) { try { return Number(fs.readFileSync(path.join(dataDir, 'postmaster.pid'), 'utf8').split(/\r?\n/)[0]); } catch (e) { return 0; } }
const errLines = (out) => out.trim().split(NL).filter((l) => /ERROR/.test(l)).join(' ').slice(0, 400);
/** SQL literal of any JS string, written with chr() for every non-printable-ASCII code unit (argv / stdin code pages never matter) */
function lit(s) {
  if (s === null || s === undefined) return 'NULL';
  if (s === '') return "''";
  const parts = []; let buf = '';
  for (const ch of s) { const c = ch.codePointAt(0); if (c >= 32 && c < 127 && ch !== "'") buf += ch; else { if (buf) { parts.push("'" + buf + "'"); buf = ''; } parts.push(ch === "'" ? "''''" : 'chr(' + c + ')'); } }
  if (buf) parts.push("'" + buf + "'");
  return '(' + parts.join(' || ') + ')';
}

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
async function createDb(name) {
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
function up(url, f) {
  const id = path.basename(f).replace('.up.sql', '');
  return { id, r: psql(url, [['-f', f], ['-c', "INSERT INTO audit.schema_migrations (migration_id, file_sha256) VALUES ('" + id + "', '" + sha256File(f) + "')"]], true) };
}
function down(url, f, extraSet) {
  const id = path.basename(f).replace('.up.sql', '');
  const parts = [['-c', "DELETE FROM audit.schema_migrations WHERE migration_id = '" + id + "'"]];
  if (extraSet) parts.push(['-c', extraSet]);
  parts.push(['-f', f.replace('.up.sql', '.down.sql')]);
  return { id, r: psql(url, parts, true) };
}
function upAll(url, migs, tag) {
  for (const x of migs) {
    const { id, r } = up(url, x);
    if (!r.ok) { step(tag + 'UP ' + id, 'FAIL', r.out.trim().slice(0, 800)); return false; }
  }
  step(tag + 'UP ' + migs.length + ' migrations in order (' + path.basename(migs[0]).slice(0, 4) + '..' + path.basename(migs[migs.length - 1]).replace('.up.sql', '') + ')', 'PASS', '');
  return true;
}
const val = (url, sql) => { const r = qa(url, sql); if (!r.ok) throw new Error('QUERY_FAILED ' + r.out.slice(0, 300)); return r.out; };
const sorted = (a) => a.slice().sort();
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const diffOf = (want, got) => ({ missing: want.filter((x) => got.indexOf(x) < 0), extra: got.filter((x) => want.indexOf(x) < 0) });
const refusedWith = (r, code) => !r.ok && r.out.indexOf(code) >= 0;

// ------------------------------------------------------------------------------------------------ TS side (the decided rule)
let TS = null;
async function loadTs() {
  const C = await import(pathToFileURL(path.join(LOCAL, 'fc', 'src', 'condition.ts')).href);
  const Rc = await import(pathToFileURL(path.join(LOCAL, 'fc', 'src', 'reconcile.ts')).href);
  TS = { C, Rc };
}
const tsFx = (f) => TS.C.resolveFcCondition(FX.tsRow(f), FX.listingView(f.batch));
const tsGx = (f) => TS.C.resolveFcCondition(GX.tsRow(f), GX.listingView());
const pick = (t) => ({ status: t.status, eff: t.effective_condition, basis: t.basis, compat: t.compat_marker, lmark: t.listing_marker, reason: t.reason });
/** the TS 4B NEW set over both fixtures (D1 RETAIN reading); read-error rows excluded where the operational rule drops them */
function tsNewSet(opts) {
  const ids = [];
  for (const f of FX.FC_ROWS) { if (f.dbOnly) continue; const t = tsFx(f); if (t.status === 'RESOLVED' && t.effective_condition === 'NEW') ids.push(f.forecast_id); }
  for (const f of GX.FC_ROWS) { const t = tsGx(f); if (t.status === 'RESOLVED' && t.effective_condition === 'NEW' && !(opts.dropReadErrors && f.readError)) ids.push(f.forecast_id); }
  return ids;
}
const REVIEW_IDS = () => FX.FC_ROWS.filter((f) => f.expect.reason === 'FC_REVIEW_REQUIRED').map((f) => f.forecast_id).concat(GX.FC_ROWS.filter((f) => f.expect.reason === 'FC_REVIEW_REQUIRED').map((f) => f.forecast_id));
const UNKNOWN_IDS = () => FX.FC_ROWS.filter((f) => f.expect.status === 'UNKNOWN').map((f) => f.forecast_id);

function scen(id, name, fn) {
  const t0 = Date.now();
  try { const r = fn(); steps.push({ name: 'SCENARIO ' + id + ' ' + name, status: r.ok ? 'PASS' : 'FAIL', detail: r.detail, ms: Date.now() - t0 }); log((r.ok ? 'PASS ' : 'FAIL ') + 'SCENARIO ' + id + ' ' + name + '  ' + r.detail); }
  catch (e) { steps.push({ name: 'SCENARIO ' + id + ' ' + name, status: 'FAIL', detail: String(e && e.stack || e).slice(0, 600) }); log('FAIL SCENARIO ' + id + ' ' + name + '  ' + String(e && e.message || e)); }
}
const selSql = (d, o, by) => 'UPDATE staging.six_option_selection SET selected_option = ' + (o === null ? 'NULL' : lit(o)) + ', selected_by = ' + (o === null ? 'NULL' : "'" + (by || 'SYN-ENGINEER-KD') + "'") +
  ', selected_at = ' + (o === null ? 'NULL' : "'2026-12-20 12:00:00+08'") + " WHERE decision_id = '" + d + "'";

// ------------------------------------------------------------------------------------------------ DB A
function runDbA(url) {
  const opIds = (d1, d4, d5) => qj(url, 'SELECT forecast_id FROM staging.fc_planning_operational(' + lit(d1) + ', ' + lit(d4) + ', ' + lit(d5) + ')').map((r) => r.forecast_id);
  const candIds = (d1, d4, d5) => qj(url, 'SELECT forecast_id FROM staging.fc_planning_new_candidate(' + lit(d1) + ', ' + lit(d4) + ', ' + lit(d5) + ") WHERE batch_id LIKE 'SYN4B-%'").map((r) => r.forecast_id);
  const combos = []; for (const d1 of ['RETAIN', 'NORMALIZE']) for (const d5 of ['RETAIN', 'NORMALIZE', 'DERIVE_WITH_REVIEW_RECORD']) combos.push([d1, d5]);

  scen('G00', 'baseline: six decisions OPEN, nothing selected, active view empty, real data 0, approved types 0; engineering class of every A-D4 catalog option (exact code)', () => {
    const open = val(url, "SELECT count(*) FROM staging.v_six_decision_status WHERE status = 'OPEN'");
    const sel = val(url, 'SELECT count(*) FROM staging.six_option_selection WHERE selected_option IS NOT NULL');
    const act = val(url, 'SELECT count(*) FROM staging.v_fc_planning_new_active');
    const real = val(url, "SELECT count(*) FROM raw.import_batch WHERE data_authorization <> 'SYNTHETIC_ONLY' OR NOT is_synthetic");
    const appr = val(url, 'SELECT count(*) FROM staging.column_type_approval');
    const cls = qj(url, "SELECT option_code, option_status, staging.six_d4_4b_compat(option_code) AS cls FROM staging.six_option_catalog WHERE decision_id = 'A-D4' ORDER BY option_code");
    const want = { DERIVE_FROM_LISTING: 'INCOMPATIBLE_HISTORY_ONLY', DERIVE_FROM_LISTING_4B: '4B_COMPATIBLE', RAW_STAGING_ONLY: 'INCOMPATIBLE_HISTORY_ONLY' };
    const clsOk = cls.length === 3 && cls.every((c) => want[c.option_code] === c.cls);
    return { ok: open === '6' && sel === '0' && act === '0' && real === '0' && appr === '0' && clsOk, detail: 'open ' + open + ' selected ' + sel + ' active ' + act + ' real batches ' + real + ' type approvals ' + appr + ' | ' + cls.map((c) => c.option_code + ' [' + c.option_status + '] ' + c.cls).join(' | ') };
  });

  scen('G01', 'T2 selection gate: a NEW A-D4 selection of either 0007 option, or of any whitespace / case / look-alike variant, is refused and changes nothing; the exact 4B code is accepted; reset to OPEN', () => {
    const before = val(url, DATA_SEL); const lines = []; let bad = 0;
    for (const o of OLD_D4) { const r = qa(url, selSql('A-D4', o)); const ok = refusedWith(r, 'SIX_OPTION_4B_INCOMPATIBLE'); if (!ok) bad++; lines.push(o + (ok ? ' refused 4B_INCOMPATIBLE' : ' NOT REFUSED ' + r.out.slice(0, 120))); }
    for (const o of VARIANTS) { const r = qa(url, selSql('A-D4', o)); const ok = !r.ok && (r.out.indexOf('SIX_OPTION_4B_INCOMPATIBLE') >= 0 || /foreign key/i.test(r.out)); if (!ok) bad++; lines.push(JSON.stringify(o) + (ok ? (r.out.indexOf('SIX_OPTION_4B_INCOMPATIBLE') >= 0 ? ' refused 4B_INCOMPATIBLE' : ' refused FK') : ' NOT REFUSED')); }
    const unchanged = val(url, DATA_SEL) === before;
    const acc = qa(url, selSql('A-D4', D4B)); const now = val(url, "SELECT selected_option FROM staging.six_option_selection WHERE decision_id = 'A-D4'");
    const rs = qa(url, selSql('A-D4', null)); const back = val(url, DATA_SEL) === before;
    return { ok: bad === 0 && unchanged && acc.ok && now === D4B && rs.ok && back, detail: (OLD_D4.length + VARIANTS.length) + ' attempts, not refused ' + bad + ', selection unchanged ' + unchanged + '; exact ' + D4B + ' accepted ' + acc.ok + '; reset OPEN ' + (rs.ok && back) + ' | ' + lines.join(' | ') };
  });

  scen('G02', 'T2 operational entry: staging.fc_planning_operational refuses the 0007 options and every variant (SIX_OPTION_4B_INCOMPATIBLE), an OPEN option gives 0 rows; the comparison function still answers for the old options', () => {
    const lines = []; let bad = 0;
    for (const o of OLD_D4.concat(VARIANTS)) for (const [d1, d5] of [['RETAIN', 'NORMALIZE'], ['NORMALIZE', 'RETAIN']]) {
      const r = qa(url, 'SELECT count(*) FROM staging.fc_planning_operational(' + lit(d1) + ', ' + lit(o) + ', ' + lit(d5) + ')');
      if (!refusedWith(r, 'SIX_OPTION_4B_INCOMPATIBLE')) { bad++; lines.push(JSON.stringify(o) + ' ' + d1 + '/' + d5 + ' NOT REFUSED ' + r.out.slice(0, 80)); }
    }
    const nul = [val(url, "SELECT count(*) FROM staging.fc_planning_operational(NULL, 'DERIVE_FROM_LISTING_4B', 'NORMALIZE')"), val(url, "SELECT count(*) FROM staging.fc_planning_operational('RETAIN', NULL, 'NORMALIZE')"), val(url, "SELECT count(*) FROM staging.fc_planning_operational('RETAIN', 'DERIVE_FROM_LISTING_4B', NULL)")];
    const cmp = OLD_D4.map((o) => { const r = qa(url, "SELECT count(*) FROM staging.fc_planning_new_candidate('RETAIN', '" + o + "', 'NORMALIZE')"); return r.ok; });
    return { ok: bad === 0 && nul.every((x) => x === '0') && cmp.every(Boolean), detail: ((OLD_D4.length + VARIANTS.length) * 2) + ' operational calls, not refused ' + bad + '; OPEN D1 / D4 / D5 rows ' + nul.join('/') + '; comparison function answers for old options ' + cmp.every(Boolean) + (lines.length ? ' | ' + lines.join(' | ') : '') };
  });

  scen('G03', 'T2 no back door: editing the catalog status of an old option to CANDIDATE, or adding a new A-D4 code, does not open the selection gate or the operational entry (classes are code-based, not status-based); catalog restored', () => {
    const cat0 = val(url, DATA_CAT);
    const e1 = qa(url, "UPDATE staging.six_option_catalog SET option_status = 'CANDIDATE' WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING'");
    const s1 = qa(url, selSql('A-D4', 'DERIVE_FROM_LISTING'));
    const o1 = qa(url, "SELECT count(*) FROM staging.fc_planning_operational('RETAIN', 'DERIVE_FROM_LISTING', 'NORMALIZE')");
    const r1 = qa(url, "UPDATE staging.six_option_catalog SET option_status = 'CANDIDATE_NOT_RECOMMENDED' WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING'");
    const e2 = qa(url, "INSERT INTO staging.six_option_catalog (decision_id, option_code, option_status, description) VALUES ('A-D4', 'DERIVE_FROM_LISTING_4B_SYN', 'CANDIDATE', 'SYN probe (KD G03), removed after')");
    const s2 = qa(url, selSql('A-D4', 'DERIVE_FROM_LISTING_4B_SYN'));
    const o2 = qa(url, "SELECT count(*) FROM staging.fc_planning_operational('RETAIN', 'DERIVE_FROM_LISTING_4B_SYN', 'NORMALIZE')");
    const r2 = qa(url, "DELETE FROM staging.six_option_catalog WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING_4B_SYN'");
    const cat1 = val(url, DATA_CAT); const sel = val(url, "SELECT count(*) FROM staging.six_option_selection WHERE selected_option IS NOT NULL");
    const ok = e1.ok && refusedWith(s1, 'SIX_OPTION_4B_INCOMPATIBLE') && refusedWith(o1, 'SIX_OPTION_4B_INCOMPATIBLE') && r1.ok && e2.ok && refusedWith(s2, 'SIX_OPTION_4B_INCOMPATIBLE') && refusedWith(o2, 'SIX_OPTION_4B_INCOMPATIBLE') && r2.ok && cat1 === cat0 && sel === '0';
    return { ok, detail: 'status edit: selection refused ' + refusedWith(s1, 'SIX_OPTION_4B_INCOMPATIBLE') + ', operational refused ' + refusedWith(o1, 'SIX_OPTION_4B_INCOMPATIBLE') + '; new code: selection refused ' + refusedWith(s2, 'SIX_OPTION_4B_INCOMPATIBLE') + ', operational refused ' + refusedWith(o2, 'SIX_OPTION_4B_INCOMPATIBLE') + '; catalog restored ' + (cat1 === cat0) + ', selected ' + sel };
  });

  scen('G04', 'history / comparison kept: the 0007 options still give their 0007 sets through the comparison function (RAW [] / DERIVE 13,19,22,23,27 on the round j rows) and the catalog keeps all three A-D4 rows and texts', () => {
    const raw = candIds('RETAIN', 'RAW_STAGING_ONLY', 'NORMALIZE'), der = candIds('RETAIN', 'DERIVE_FROM_LISTING', 'NORMALIZE');
    const c = qj(url, "SELECT option_code, option_status, description FROM staging.six_option_catalog WHERE decision_id = 'A-D4' ORDER BY option_code");
    const txt = c.every((r) => r.option_code === D4B ? r.option_status === 'CANDIDATE' : r.option_status === 'CANDIDATE_NOT_RECOMMENDED' && /\[0032 R-D2: not compatible with Owner 4B/.test(r.description));
    return { ok: raw.length === 0 && same(der, ['SYN4B-FC-13', 'SYN4B-FC-19', 'SYN4B-FC-22', 'SYN4B-FC-23', 'SYN4B-FC-27']) && c.length === 3 && txt, detail: 'RAW ' + JSON.stringify(sorted(raw)) + ' DERIVE ' + JSON.stringify(sorted(der)) + ' catalog rows ' + c.length + ' texts kept ' + txt };
  });

  const rowsR = qj(url, "SELECT * FROM staging.fc_condition_4b('RETAIN') WHERE batch_id = '" + GX.BATCH + "'");
  const byR = new Map(rowsR.map((r) => [r.forecast_id, r]));
  const sq = (s) => ({ status: s.condition_status, eff: s.effective_condition, basis: s.condition_basis, compat: s.compat_marker, lmark: s.listing_marker, reason: s.reason });

  scen('G05', 'T3: per-row parity of the gate rows (fc_condition_4b RETAIN == condition.ts == expectation); a JS-blank binding status (U+3000, TAB) is 4B NEW and now kept by D5 NORMALIZE / DERIVE; D5 RETAIN only removes (exact-value option effect); operational set == condition.ts NEW set', () => {
    const bad = [];
    for (const f of GX.FC_ROWS) {
      const s = byR.get(f.forecast_id); if (!s) { bad.push(f.forecast_id + ' no SQL row'); continue; }
      const t = pick(tsGx(f));
      if (JSON.stringify(sq(s)) !== JSON.stringify(f.expect)) bad.push(f.forecast_id + ' SQL ' + JSON.stringify(sq(s)) + ' != expect ' + JSON.stringify(f.expect));
      if (JSON.stringify(t) !== JSON.stringify(f.expect)) bad.push(f.forecast_id + ' TS ' + JSON.stringify(t) + ' != expect ' + JSON.stringify(f.expect));
    }
    // round m MB (0035): a decisive header present without a cell is held, not a trusted blank (SYN4B-FC-29, SYNG-FC-09)
    const missing35 = val(url, "SELECT (to_regprocedure('staging.six_source_cell_missing()') IS NOT NULL)::text") === 'true' ? ['SYN4B-FC-29', 'SYNG-FC-09'] : [];
    const want = tsNewSet({ dropReadErrors: true }).filter((x) => missing35.indexOf(x) < 0);
    const n = opIds('RETAIN', D4B, 'NORMALIZE'), d = opIds('RETAIN', D4B, 'DERIVE_WITH_REVIEW_RECORD'), r = opIds('RETAIN', D4B, 'RETAIN');
    const t3 = GX.FC_ROWS.filter((f) => f.t3).map((f) => f.forecast_id);
    const dr = diffOf(n, r);
    const ok = bad.length === 0 && same(n, want) && same(d, n) && dr.extra.length === 0 && same(dr.missing, t3.concat(['SYN4B-FC-27'])) && t3.every((x) => n.indexOf(x) >= 0);
    return { ok, detail: 'gate rows ' + GX.FC_ROWS.length + ' parity bad ' + bad.length + '; NORMALIZE == TS set ' + same(n, want) + ' (' + n.length + ' rows); DERIVE == NORMALIZE ' + same(d, n) + '; D5 RETAIN removes ' + JSON.stringify(sorted(dr.missing)) + ' adds ' + JSON.stringify(dr.extra) + (bad.length ? ' | ' + bad.join(' | ') : '') + (same(n, want) ? '' : ' | diff ' + JSON.stringify(diffOf(want, n))) };
  });

  scen('G06', 'no source / read failure never NEW: missing column, missing listing source and duplicated source stay UNKNOWN and in no operational set (2 D1 x 3 D5); a cell landed as ERROR is dropped even when its text looks blank (fc_condition_4b alone would read it as 4B NEW)', () => {
    const unk = UNKNOWN_IDS(); const errRows = GX.FC_ROWS.filter((f) => f.readError).map((f) => f.forecast_id);
    const cells = qj(url, "SELECT batch_id, sheet, source_row_number, header_text FROM staging.six_cell_read_error_rows() WHERE batch_id = '" + GX.BATCH + "' ORDER BY sheet, source_row_number");
    const leaks = [];
    for (const [d1, d5] of combos) { const got = opIds(d1, D4B, d5); const l = got.filter((x) => unk.indexOf(x) >= 0 || errRows.indexOf(x) >= 0); if (l.length) leaks.push(d1 + '/' + d5 + ' ' + l.join(',')); }
    const g4 = byR.get('SYNG-FC-04'), g6 = byR.get('SYNG-FC-06');
    const textReading = g4 && g4.condition_status === 'RESOLVED' && g4.compat_marker === 'LEGACY_BLANK_FC_DEFAULT' && g6 && g6.listing_marker === 'RC5_LISTING_BLANK_DEFAULT';
    const src7 = ['SYN4B-FC-18', 'SYN4B-FC-24', 'SYN4B-FC-31', 'SYN4B-FC-41', 'SYN4B-FC-51', 'SYN4B-FC-61', 'SYN4B-FC-71'];   // missing / duplicated column or source (round j S04)
    return { ok: leaks.length === 0 && unk.length === 10 && src7.every((x) => unk.indexOf(x) >= 0) && cells.length === 3 && textReading, detail: 'UNKNOWN ' + unk.join(',') + '; ERROR cells ' + cells.map((c) => c.sheet + '#' + c.source_row_number + '.' + c.header_text).join(',') + '; read-error rows ' + errRows.join(',') + ' (per-row text reading: FC-04 ' + (g4 && g4.condition_status + '/' + g4.compat_marker) + ', FC-06 ' + (g6 && g6.condition_status + '/' + g6.listing_marker) + ')' + (leaks.length ? ' | LEAK ' + leaks.join(' | ') : ' | leaks 0') };
  });

  scen('G07', 'REVIEW_REQUIRED (any spelling, incl. NBSP / U+3000 padding) and Like New (any spelling, incl. a listing like_new under D1 NORMALIZE) are in no operational set (2 D1 x 3 D5)', () => {
    const rr = REVIEW_IDS();
    const ln = FX.FC_ROWS.filter((f) => f.expect.eff === 'LIKE_NEW').map((f) => f.forecast_id).concat(GX.FC_ROWS.filter((f) => f.expect.eff === 'LIKE_NEW' || f.d1norm === 'LIKE_NEW').map((f) => f.forecast_id));
    const leaks = [];
    for (const [d1, d5] of combos) { const got = opIds(d1, D4B, d5); const l = got.filter((x) => rr.indexOf(x) >= 0 || ln.indexOf(x) >= 0); if (l.length) leaks.push(d1 + '/' + d5 + ' ' + l.join(',')); }
    const g3 = byR.get('SYNG-FC-03');
    return { ok: leaks.length === 0 && rr.length >= 4 && ln.length >= 6 && g3 && g3.condition_status === 'EXCLUDED', detail: 'review rows ' + rr.join(',') + '; like-new rows ' + ln.join(',') + (leaks.length ? ' | LEAK ' + leaks.join(' | ') : ' | leaks 0') };
  });

  scen('G08', 'FC-A unchanged: the unique equal pair (FC-21 unbound blank + FC-22 bound New) is two rows in the operational set, the result has no quantity column; fc/src/reconcile.ts counts it once', () => {
    const p = qj(url, "SELECT forecast_id, condition_basis, compat_marker FROM staging.fc_planning_operational('RETAIN', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE') WHERE forecast_id IN ('SYN4B-FC-21', 'SYN4B-FC-22') ORDER BY forecast_id");
    const res = val(url, "SELECT pg_get_function_result('staging.fc_planning_operational(text, text, text)'::regprocedure)");
    const noQty = !/qty|quantity|total_fc|jan|sum/i.test(res);
    const pair = FX.FC_ROWS.filter((f) => f.forecast_id === 'SYN4B-FC-21' || f.forecast_id === 'SYN4B-FC-22').map((f) => FX.tsRow(f));
    const ctx = { companies: new Set([FX.SCOPE.company]), sites: new Set([FX.SCOPE.company + '|' + FX.SCOPE.country + '|' + FX.SCOPE.marketplace]), skus: new Set(['SYN4B-SKU-E']), snapshot_seq: new Map([['SYN4B-B1', 1]]) };
    const rep = TS.Rc.reconcileFcQuantities(pair, FX.listingView('SYN4B-B1'), ctx); const k = rep.keys[0];
    const okTs = rep.keys.length === 1 && k.status === 'PROMOTABLE' && k.quantity_rule === TS.Rc.FC_A_UNIQUE_EQUAL_PAIR && k.promotable_qty === '100';
    return { ok: okTs && noQty && p.length === 2 && p[0].compat_marker === 'LEGACY_BLANK_FC_DEFAULT' && p[1].condition_basis === 'TRUSTED_LISTING', detail: 'SQL ' + JSON.stringify(p) + '; no quantity column ' + noQty + '; TS keys ' + rep.keys.length + ' ' + (k && k.quantity_rule) + ' qty ' + (k && k.promotable_qty) };
  });

  scen('G09', 'T4 kept: a duplicated listing id (FC-24) and a duplicated header column (FC-71) stay UNKNOWN and are in no operational set', () => {
    const rows = qj(url, "SELECT forecast_id, condition_status, reason FROM staging.fc_condition_4b('RETAIN') WHERE forecast_id IN ('SYN4B-FC-24', 'SYN4B-FC-71') ORDER BY forecast_id");
    const leaks = []; for (const [d1, d5] of combos) { const got = opIds(d1, D4B, d5).filter((x) => x === 'SYN4B-FC-24' || x === 'SYN4B-FC-71'); if (got.length) leaks.push(d1 + '/' + d5); }
    return { ok: rows.length === 2 && rows[0].reason === 'FC_LISTING_BINDING_AMBIGUOUS' && rows[1].reason === 'FC_CONDITION_COLUMN_DUPLICATED' && rows.every((r) => r.condition_status === 'UNKNOWN') && leaks.length === 0, detail: JSON.stringify(rows) + ' leaks ' + leaks.length };
  });

  scen('G10', 'T1: staging.listing_condition_rc5(RETAIN) == condition.ts RC-5 on every landed listing row; the 0007 D1 view differs exactly on the blank listings (history label, not read by planning); no planning object reads v_six_d1_*; D1 NORMALIZE changes exactly FC-16 / SYNG-FC-07 (option effect, Like New stays Like New)', () => {
    const lr = qj(url, "SELECT batch_id, source_row_number, marketplace_sku_id, src_inventory_condition, condition_status, effective_condition, listing_marker, reason FROM staging.listing_condition_rc5('RETAIN') ORDER BY batch_id, source_row_number");
    const all = FX.LISTINGS.map((l) => ({ l, raw: l.inventory_condition })).concat(GX.LISTINGS.map((l) => ({ l, raw: l.inventory_condition === undefined ? null : (l.inventory_condition && typeof l.inventory_condition === 'object' ? l.inventory_condition.v : l.inventory_condition) })));
    const bad = [];
    for (const { l, raw } of all) {
      const s = lr.find((x) => x.batch_id === l.batch && x.source_row_number === l.row);
      if (!s) { bad.push(l.batch + '#' + l.row + ' no SQL row'); continue; }
      const p = GX.tsProbeForListing(l, raw); const t = TS.C.resolveFcCondition(p.row, p.listing);
      const tv = t.status === 'RESOLVED' ? 'RESOLVED/' + t.effective_condition + '/' + (t.listing_marker || '') : t.status + '/' + t.reason;
      const sv = s.condition_status === 'RESOLVED' ? 'RESOLVED/' + s.effective_condition + '/' + (s.listing_marker || '') : s.condition_status + '/' + s.reason;
      if (tv !== sv) bad.push(l.batch + '#' + l.row + ' SQL ' + sv + ' TS ' + tv);
    }
    const d1v = qj(url, "SELECT v.batch_id, v.source_row_number, v.marketplace_sku_id, v.derived_effective_condition AS d0007, r.effective_condition AS rc5 FROM staging.v_six_d1_retain v JOIN staging.listing_condition_rc5('RETAIN') r ON r.batch_id = v.batch_id AND r.source_row_number = v.source_row_number WHERE v.derived_effective_condition IS DISTINCT FROM r.effective_condition ORDER BY 1, 2");
    const diffIds = d1v.map((x) => x.marketplace_sku_id + '(' + (x.d0007 === null ? 'NULL' : x.d0007) + '->' + x.rc5 + ')');
    const d1Ok = same(d1v.map((x) => x.marketplace_sku_id), ['SYN4B-MS-3', 'SYNG-MS-BL', 'SYNG-MS-NULL', 'SYNG-MS-ERR']) && d1v.every((x) => x.rc5 === 'NEW');
    const bodies = val(url, "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'staging' AND p.proname IN ('fc_planning_operational', 'fc_planning_new_candidate', 'fc_condition_4b', 'listing_condition_rc5') AND pg_get_functiondef(p.oid) LIKE '%v_six_d1_%'");
    const viewRef = val(url, "SELECT count(*) FROM pg_views WHERE schemaname = 'staging' AND viewname = 'v_fc_planning_new_active' AND definition LIKE '%v_six_d1_%'");
    const deps = qj(url, "SELECT DISTINCT p.proname FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid JOIN pg_proc p ON p.oid = d.refobjid WHERE r.ev_class = 'staging.v_fc_planning_new_active'::regclass ORDER BY 1").map((r) => r.proname);
    const rN = opIds('RETAIN', D4B, 'NORMALIZE'), nN = opIds('NORMALIZE', D4B, 'NORMALIZE'); const dn = diffOf(rN, nN);
    const nOk = dn.missing.length === 0 && same(dn.extra, ['SYN4B-FC-16', 'SYNG-FC-07']);
    const ok = bad.length === 0 && lr.length >= all.length && d1Ok && bodies === '0' && viewRef === '0' && deps.indexOf('fc_planning_operational') >= 0 && deps.indexOf('fc_planning_new_candidate') < 0 && nOk;
    return { ok, detail: 'listing rows ' + lr.length + ' parity bad ' + bad.length + '; 0007 D1 view differs on ' + diffIds.join(',') + '; planning bodies reading v_six_d1_* ' + bodies + ', active view ref ' + viewRef + ', active view calls [' + deps.join(',') + ']; D1 NORMALIZE vs RETAIN adds ' + JSON.stringify(sorted(dn.extra)) + ' removes ' + JSON.stringify(dn.missing) + (bad.length ? ' | ' + bad.join(' | ') : '') };
  });

  scen('G11', 'promotion: no promotion entry consumes the six-column planning objects or the FC sheet (no staging / core promote_* function body reads them, no core FC table); 0007 options therefore cannot reach promotion', () => {
    const fns = qj(url, "SELECT n.nspname || '.' || p.proname AS f, (pg_get_functiondef(p.oid) ~* '(fc_regular_forecast|six_option|fc_planning|fc_condition_4b|inventory_condition)') AS hit FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('staging', 'core') AND p.proname LIKE 'promote%' AND p.prokind = 'f' ORDER BY 1");
    const hits = fns.filter((x) => x.hit).map((x) => x.f);
    const coreFc = val(url, "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'core' AND (table_name LIKE '%forecast%' OR table_name LIKE 'fc%')");
    return { ok: fns.length > 0 && hits.length === 0 && coreFc === '0', detail: 'promote functions ' + fns.length + ', reading six / FC objects ' + hits.length + (hits.length ? ' [' + hits.join(',') + ']' : '') + '; core FC tables ' + coreFc };
  });
}

// ------------------------------------------------------------------------------------------------ DB M migration proof
async function migrationProof(migs) {
  const name = 'km_disposable_rdgmig_' + stamp.slice(0, 14);
  const url = await createDb(name);
  if (!url) return;
  const f = migs.find((x) => path.basename(x) === MIG + '.up.sql');
  const pre = migs.filter((x) => path.basename(x) < MIG), post = migs.filter((x) => path.basename(x) > MIG + '.up.sql');
  if (!upAll(url, pre, 'M ')) return;
  const ld = sqlIn(url, FX.sqlLoad() + GX.sqlLoad());
  if (!ld.ok) { step('M fixture load (pre-0033 rows)', 'FAIL', errLines(ld.out)); return; }
  // a 4B-incompatible selection written BEFORE 0033 (allowed then): kept as history by 0033
  for (const [d, o] of [['A-D1', 'RETAIN'], ['A-D4', 'DERIVE_FROM_LISTING'], ['A-D5', 'NORMALIZE']]) { const r = qa(url, selSql(d, o, 'SYN-ENGINEER-PRE0033')); if (!r.ok) { step('M synthetic pre-0033 selection ' + d, 'FAIL', r.out); return; } }
  const ids = (sql) => { const r = qa(url, "SELECT coalesce(string_agg(forecast_id, ',' ORDER BY forecast_id), '') FROM (" + sql + ') z'); return r.ok ? r.out : 'REFUSED:' + (/SIX_OPTION_4B_INCOMPATIBLE/.test(r.out) ? 'SIX_OPTION_4B_INCOMPATIBLE' : errLines(r.out)); };
  const fp = () => val(url, FINGERPRINT);
  const snap = () => ({ raw: val(url, DATA_RAW), sel: val(url, DATA_SEL), cat: val(url, DATA_CAT),
    oldRaw: ids("SELECT forecast_id FROM staging.fc_planning_new_candidate('RETAIN', 'RAW_STAGING_ONLY', 'NORMALIZE')"),
    oldDer: ids("SELECT forecast_id FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'NORMALIZE')"),
    b4R: ids("SELECT forecast_id FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_4B', 'RETAIN')"),
    b4N: ids("SELECT forecast_id FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE')"),
    active: ids('SELECT forecast_id FROM staging.v_fc_planning_new_active') });
  const split = (s) => (s ? s.split(',') : []);
  const want4b = tsNewSet({ dropReadErrors: false });
  const fp0 = fp(), s0 = snap();
  const actD = diffOf(want4b, split(s0.active));
  const t3 = GX.FC_ROWS.filter((x) => x.t3).map((x) => x.forecast_id);
  const t3Pre = t3.filter((x) => split(s0.b4N).indexOf(x) >= 0);
  step('M1 pre-0033 state (0001..0032, fixture rows, synthetic selection D1 RETAIN / D4 DERIVE_FROM_LISTING / D5 NORMALIZE); counterexamples: the active view follows the 4B-incompatible option, and D5 NORMALIZE drops the JS-blank binding rows',
    s0.active === s0.oldDer && actD.missing.length > 0 && actD.extra.indexOf('SYN4B-FC-19') >= 0 && t3Pre.length === 0 ? 'PASS' : 'FAIL',
    'fp ' + fp0 + '; T2: active == DERIVE_FROM_LISTING set ' + (s0.active === s0.oldDer) + ', vs condition.ts 4B missing ' + JSON.stringify(actD.missing) + ' extra ' + JSON.stringify(actD.extra) + '; T3: 0032 NORMALIZE keeps of ' + t3.join(',') + ': ' + JSON.stringify(t3Pre));

  const u1 = up(url, f); const fp1 = fp(), s1 = snap();
  const addN = diffOf(split(s0.b4N), split(s1.b4N));
  step('M2 UP ' + MIG + ' over the pre-0033 rows and selection: raw rows, selection row, catalog, old-option and 4B D5-RETAIN outputs unchanged; 4B D5-NORMALIZE gains exactly the JS-blank rows; the active view now refuses the kept old option',
    u1.r.ok && fp1 !== fp0 && s1.raw === s0.raw && s1.sel === s0.sel && s1.cat === s0.cat && s1.oldRaw === s0.oldRaw && s1.oldDer === s0.oldDer && s1.b4R === s0.b4R && addN.missing.length === 0 && same(addN.extra, t3) && s1.active === 'REFUSED:SIX_OPTION_4B_INCOMPATIBLE' ? 'PASS' : 'FAIL',
    'fp ' + fp0.slice(0, 12) + ' -> ' + fp1.slice(0, 12) + ' raw eq ' + (s1.raw === s0.raw) + ' sel eq ' + (s1.sel === s0.sel) + ' cat eq ' + (s1.cat === s0.cat) + ' old outputs eq ' + (s1.oldRaw === s0.oldRaw && s1.oldDer === s0.oldDer) + ' 4B RETAIN eq ' + (s1.b4R === s0.b4R) + ' 4B NORMALIZE adds ' + JSON.stringify(addN.extra) + ' removes ' + JSON.stringify(addN.missing) + ' active ' + s1.active + (u1.r.ok ? '' : ' ' + errLines(u1.r.out)));

  const m3a = qa(url, selSql('A-D4', 'RAW_STAGING_ONLY'));
  const m3b = qa(url, selSql('A-D4', 'DERIVE_FROM_LISTING', 'SYN-ENGINEER-RESELECT'));
  const kept = val(url, "SELECT selected_option || '|' || selected_by FROM staging.six_option_selection WHERE decision_id = 'A-D4'");
  step('M3 the kept old selection stays as evidence: moving it to the other old option, or re-writing it under a new actor, is refused; the row is unchanged',
    refusedWith(m3a, 'SIX_OPTION_4B_INCOMPATIBLE') && refusedWith(m3b, 'SIX_OPTION_4B_INCOMPATIBLE') && val(url, DATA_SEL) === s0.sel && kept === 'DERIVE_FROM_LISTING|SYN-ENGINEER-PRE0033' ? 'PASS' : 'FAIL',
    'to RAW refused ' + refusedWith(m3a, 'SIX_OPTION_4B_INCOMPATIBLE') + '; re-write refused ' + refusedWith(m3b, 'SIX_OPTION_4B_INCOMPATIBLE') + '; row ' + kept);

  const d1 = down(url, f, null); const fp2 = fp(), s2 = snap();
  step('M4 DOWN ' + MIG + ': catalog fingerprint (incl. staging view / function comments) = pre-0033 exactly; every row and every output identical to M1 (the down also re-opens the 0032 behaviour, by design)',
    d1.r.ok && fp2 === fp0 && JSON.stringify(s2) === JSON.stringify(s0) ? 'PASS' : 'FAIL', 'fp equal ' + (fp2 === fp0) + ' data equal ' + (JSON.stringify(s2) === JSON.stringify(s0)) + (d1.r.ok ? '' : ' ' + errLines(d1.r.out)));

  const u2 = up(url, f); const fp3 = fp(), s3 = snap();
  step('M5 UP ' + MIG + ' again (re-upgrade): same fingerprint and same rows / outputs as M2', u2.r.ok && fp3 === fp1 && JSON.stringify(s3) === JSON.stringify(s1) ? 'PASS' : 'FAIL',
    'fp equal ' + (fp3 === fp1) + ' data equal ' + (JSON.stringify(s3) === JSON.stringify(s1)) + (u2.r.ok ? '' : ' ' + errLines(u2.r.out)));

  const u3 = up(url, f); const fp4 = fp();
  const dr = qa(url, "UPDATE staging.six_option_catalog SET option_status = 'CANDIDATE' WHERE decision_id = 'A-D4' AND option_code = 'RAW_STAGING_ONLY'");
  const d2 = down(url, f, null); const fpD = fp(); const u4ok = d2.r.ok;
  const u4 = up(url, f);
  const rv = qa(url, "UPDATE staging.six_option_catalog SET option_status = 'CANDIDATE_NOT_RECOMMENDED' WHERE decision_id = 'A-D4' AND option_code = 'RAW_STAGING_ONLY'");
  const u5 = up(url, f); const fp5 = fp(), s5 = snap();
  step('M6 counterexamples: UP while 0033 is applied refuses (UP_REFUSED_SIX_GATE_STATE, nothing changed); UP over a drifted A-D4 catalog refuses; after the drift is reverted UP equals M2 again',
    refusedWith(u3.r, 'UP_REFUSED_SIX_GATE_STATE') && fp4 === fp1 && dr.ok && u4ok && refusedWith(u4.r, 'UP_REFUSED_SIX_GATE_STATE') && rv.ok && u5.r.ok && fp5 === fp1 && JSON.stringify(s5) === JSON.stringify(s1) ? 'PASS' : 'FAIL',
    'second up refused ' + refusedWith(u3.r, 'UP_REFUSED_SIX_GATE_STATE') + ' fp kept ' + (fp4 === fp1) + '; drift up refused ' + refusedWith(u4.r, 'UP_REFUSED_SIX_GATE_STATE') + ' (fp while down ' + fpD.slice(0, 12) + '); after revert equal M2 ' + (fp5 === fp1 && JSON.stringify(s5) === JSON.stringify(s1)));

  const s4b = qa(url, selSql('A-D4', D4B));
  const act = split(ids('SELECT forecast_id FROM staging.v_fc_planning_new_active'));
  const wantOp = tsNewSet({ dropReadErrors: true });
  const back = qa(url, selSql('A-D4', 'DERIVE_FROM_LISTING'));
  step('M7 a synthetic 4B selection is accepted and the active view follows condition.ts (D1 RETAIN, D5 NORMALIZE, read errors dropped); the old option cannot be selected again afterwards',
    s4b.ok && same(act, wantOp) && refusedWith(back, 'SIX_OPTION_4B_INCOMPATIBLE') ? 'PASS' : 'FAIL', 'active ' + act.length + ' rows == TS ' + same(act, wantOp) + (same(act, wantOp) ? '' : ' diff ' + JSON.stringify(diffOf(wantOp, act))) + '; back to DERIVE_FROM_LISTING refused ' + refusedWith(back, 'SIX_OPTION_4B_INCOMPATIBLE'));

  for (const d of ['A-D1', 'A-D4', 'A-D5']) qa(url, selSql(d, null));
  const open = val(url, "SELECT count(*) FROM staging.v_six_decision_status WHERE status = 'OPEN'");
  if (post.length && !upAll(url, post, 'M ')) return;
  let downOk = true;
  for (const x of migs.slice().reverse()) {
    const id = path.basename(x).replace('.up.sql', '');
    const { r } = down(url, x, FLAG_OF[id] || null);
    if (!r.ok) { step('M DOWN ' + id, 'FAIL', r.out.trim().slice(0, 800)); downOk = false; break; }
  }
  if (downOk) {
    const t = psql(url, [['-f', path.join(C_DB, 'tests', 't00_helpers.sql')], ['-f', path.join(C_DB, 'tests', 't90_after_full_down.sql')]]);
    const passes = (t.out.match(/PASS: /g) || []).length;
    step("M8 six OPEN after the reset (" + open + "/6); full DOWN of every migration; EMPTY after (C's t90, " + passes + ' assertions)', open === '6' && t.ok && passes === 3 ? 'PASS' : 'FAIL', t.ok ? '' : t.out.trim().slice(0, 800));
  } else step('M8 full down', 'FAIL', 'see M DOWN');
  dropDb(name);
}

async function main() {
  log('r_d2_gate.test ' + stamp + ' node ' + process.version + ' launcher sha256 ' + sha256File(LAUNCHER));
  const own = ['persist/tests/r_d2_gate.test.cjs', 'persist/tests/r_d2_gate_fixture.cjs', 'persist/tests/r_d2_4b_fixture.cjs', 'fc/src/condition.ts', 'fc/src/reconcile.ts',
    'persist/migrations/0032_six_d4_4b_option.up.sql', 'persist/migrations/0032_six_d4_4b_option.down.sql'];
  for (const x of own) log('file ' + x + ' sha256 ' + sha256File(path.join(LOCAL, x)));
  const Wm = await import(pathToFileURL(path.join(__dirname, 'world.ts')).href);
  const migs = Wm.migrationPlan(LOCAL).up.map((st) => st.up);
  const has = migs.some((x) => path.basename(x) === MIG + '.up.sql');
  log('migration order (' + migs.length + '): ' + migs.map((x) => path.basename(x).replace('.up.sql', '')).join(', '));
  if (has) { const f = migs.find((x) => path.basename(x) === MIG + '.up.sql'); log(MIG + '.up.sql sha256 ' + sha256File(f) + ' down sha256 ' + sha256File(f.replace('.up.sql', '.down.sql'))); }
  else log(MIG + ' NOT in the migration plan');
  await loadTs();
  startPg();
  const pre = psql(state.adminUrl, [['-A', '-t'], ['-c', "SELECT 'KMPRE' || chr(31) || version() || chr(31) || host(inet_server_addr()) || chr(31) || current_setting('listen_addresses') || chr(31) || encode(textsend(current_setting('data_directory')), 'hex')"]]);
  const m = pre.out.match(/KMPRE\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\r\n]*)/);
  if (!pre.ok || !m || m[2] !== '127.0.0.1' || m[3] !== '127.0.0.1' || !KMSP.matchServerDataDir(KMSP.hexField(m[4]) || Buffer.alloc(0), state.data).ok) { step('PREFLIGHT loopback + pg-test data dir', 'FAIL', pre.out.trim()); return; }
  step('PREFLIGHT loopback + pg-test data dir', 'PASS', 'server "' + m[1].trim() + '" addr ' + m[2] + ' listen_addresses ' + m[3]);
  if (!has) { step('MIGRATION ' + MIG + ' present', 'FAIL', 'MIGRATION_0033_ABSENT'); return; }
  const dbName = 'km_disposable_rdg_' + stamp.slice(0, 14);
  const url = await createDb(dbName);
  if (!url) return;
  if (upAll(url, migs, '')) {
    const ld = sqlIn(url, FX.sqlLoad() + GX.sqlLoad());
    step('fixture load (' + (FX.FC_ROWS.length + GX.FC_ROWS.length) + ' FC rows, ' + (FX.LISTINGS.length + GX.LISTINGS.length) + ' listing rows, ' + (FX.BATCHES.length + 1) + ' synthetic batches)', ld.ok ? 'PASS' : 'FAIL', ld.ok ? '' : errLines(ld.out));
    if (ld.ok) runDbA(url);
  }
  dropDb(dbName);
  await migrationProof(migs);
}

let finished = false;
async function finish(code) {
  if (finished) return; finished = true;
  try { if (state.started) for (const d of state.dbs.slice()) dropDb(d); } catch (e) { step('DROP DATABASE', 'FAIL', String(e)); }
  try { stopPg(); } catch (e) { step('CLEANUP pg', 'FAIL', String(e)); }
  const bad = steps.filter((s) => s.status !== 'PASS');
  const scenSteps = steps.filter((s) => s.name.startsWith('SCENARIO ') || /^M[1-8] /.test(s.name));
  const summary = { suite: 'r_d2_gate', stamp, pg_version: state.version, port: args.port, pg_root: args['pg-root'], run_dir: state.run, steps: steps.length, failed: bad.length,
    scenarios: { pass: scenSteps.filter((s) => s.status === 'PASS').length, fail: scenSteps.filter((s) => s.status === 'FAIL').length, skip: scenSteps.filter((s) => s.status === 'SKIP').length },
    guarantee: 'local synthetic rows only: migration 0033 refuses the 4B-incompatible 0007 A-D4 options at the selection and the operational planning entry, keeps them as comparison / history, and the operational 4B set equals fc/src/condition.ts on these rows (read-error cells dropped); six selections stay OPEN; NOT Live data, NOT a type or data acceptance, NOT business FK / RLS / Supabase',
    steps_detail: steps };
  fs.writeFileSync(path.join(logDir, 'r_d2_gate.' + stamp + '.summary.json'), JSON.stringify(summary, null, 2) + '\n');
  log('SUMMARY steps=' + steps.length + ' failed=' + bad.length + ' scenarios pass=' + summary.scenarios.pass + ' fail=' + summary.scenarios.fail + ' skip=' + summary.scenarios.skip + (code ? ' (forced exit ' + code + ')' : ''));
  log('# r_d2_gate total ' + steps.length + ' pass ' + (steps.length - bad.length) + ' fail ' + bad.length);
  process.exit(code || (bad.length ? 1 : 0));
}
const timer = setTimeout(() => { step('OVERALL TIMEOUT ' + args.timeout + ' ms', 'FAIL', 'hung promise or stuck step'); finish(1); }, args.timeout);
main().then(() => { clearTimeout(timer); return finish(0); }, (e) => { clearTimeout(timer); step('MAIN', 'FAIL', String(e && e.stack || e)); return finish(1); });
