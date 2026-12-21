#!/usr/bin/env node
'use strict';
/*
 * r_d2_4b.test.cjs - lane JB, round j (2026-12-20): R-D2 fix. The six-column DB candidate (0007) had no A-D4 option compatible
 * with Owner decision 4B (D-U17: a trusted-read blank + unbound FC row counts as NEW with the marker LEGACY_BLANK_FC_DEFAULT).
 * Migration 0032_six_d4_4b_option adds option DERIVE_FROM_LISTING_4B and the per-row view of fc/src/condition.ts semantics.
 *
 *   node persist/tests/r_d2_4b.test.cjs --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --log-dir <abs dir>
 *        [--port <55880..55889 | 55432>] [--timeout-ms <n, default 900000>]
 *
 * Own disposable PostgreSQL only through tools/pg/pg-disposable.cjs (127.0.0.1, new run dir under --pg-root, never hard-coded),
 * own port guard, the exact data-dir PREFLIGHT copied from ship_confirm_harness.cjs (hex of textsend(data_directory) +
 * tools/pg/server-path.cjs matchServerDataDir), every database dropped, server stopped, PID / port / run dir checked; a cleanup
 * failure is a FAIL. Synthetic rows only (tests/r_d2_4b_fixture.cjs); no Live data, no network.
 *
 * DB 1 (all migrations found at run time): S00..S12 below. S01 is the R-D2 acceptance: some non-REJECTED A-D4 option must give
 *   exactly the 4B planning set that condition.ts gives. Before 0032 exists it FAILS (the reproduction kept in ROUND/JB/repro-before).
 * DB 2 (only when 0032 is in the plan): migration proof MP1..MP9 - up / down / up with rows written BEFORE 0032 kept unchanged,
 *   a drifted catalog refused, down refused while the 4B option is selected, full down + C's t90.
 * Prints "SUMMARY steps=N failed=M scenarios pass=P fail=F skip=S" and "# r_d2_4b total N pass N fail N". Exit 0 only on a full pass.
 */
const KMSP = require('../../tools/pg/server-path.cjs');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const FX = require('./r_d2_4b_fixture.cjs');

const PERSIST = path.resolve(__dirname, '..');
const LOCAL = path.resolve(PERSIST, '..');
const C_DB = path.join(LOCAL, 'db');
const LAUNCHER = path.join(LOCAL, 'tools', 'pg', 'pg-disposable.cjs');
const MARKER = 'KM_PHASE2_DISPOSABLE_PG_RUN.json';
const MIG = '0032_six_d4_4b_option';
const PORT_LO = 55880, PORT_HI = 55889;
// down flags of the later migrations (names read from their down files; same table as stock_adjust_harness.cjs)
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
// whole-catalog fingerprint (the same object classes as reconcile_db.test.cjs: columns, constraints, views, functions, triggers, indexes, schemas)
const FINGERPRINT = "SELECT md5(coalesce(string_agg(x, chr(10) ORDER BY x), '')) || ':' || count(*) FROM (" +
  " SELECT 'C:' || table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '') AS x" +
  "   FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema') AND table_schema NOT LIKE 'pg^_%' ESCAPE '^'" +
  " UNION ALL SELECT 'K:' || c.conrelid::regclass::text || '.' || c.conname || ':' || pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg^_%' ESCAPE '^'" +
  " UNION ALL SELECT 'V:' || schemaname || '.' || viewname || ':' || md5(definition) FROM pg_views WHERE schemaname NOT IN ('pg_catalog', 'information_schema')" +
  " UNION ALL SELECT 'F:' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(pg_get_functiondef(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg^_%' ESCAPE '^' AND p.prokind IN ('f', 'p')" +
  " UNION ALL SELECT 'T:' || t.tgrelid::regclass::text || '.' || t.tgname || ':' || md5(pg_get_triggerdef(t.oid)) FROM pg_trigger t WHERE NOT t.tgisinternal" +
  " UNION ALL SELECT 'I:' || schemaname || '.' || indexname || ':' || md5(indexdef) FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema')" +
  " UNION ALL SELECT 'S:' || nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public', 'pg_toast') AND nspname NOT LIKE 'pg^_%' ESCAPE '^') s";
// rows written before 0032 (raw landing, six catalog / selection): their digest must survive up / down / up
const DATA_RAW = "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', batch_id, header_snapshot_id, sheet, source_row_number, column_index, coalesce(original_value, '<NULL>'), cell_kind), chr(10) ORDER BY batch_id, sheet, source_row_number, column_index) FROM raw.source_cell), ''))" +
  " || ':' || (SELECT count(*) FROM raw.source_row) || ':' || (SELECT count(*) FROM raw.import_batch) || ':' || (SELECT count(*) FROM raw.header_column)";
const DATA_SEL = "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', decision_id, coalesce(selected_option, '<NULL>'), coalesce(selected_by, '<NULL>'), coalesce(selected_at::text, '<NULL>'), coalesce(note, '<NULL>')), chr(10) ORDER BY decision_id) FROM staging.six_option_selection), ''))";
const DATA_CAT = "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', decision_id, option_code, option_status, description), chr(10) ORDER BY decision_id, option_code) FROM staging.six_option_catalog), ''))";
const DATA_CAT_NOT_D4 = "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', decision_id, option_code, option_status, description), chr(10) ORDER BY decision_id, option_code) FROM staging.six_option_catalog WHERE decision_id <> 'A-D4'), ''))";
// the 11 columns every 0007 option returns, for a given option set (behaviour of the old options must not move)
const OLD_COLS = 'batch_id, source_row_number, forecast_id, year, company, country, marketplace, sku, marketplace_sku_id, planning_condition, option_set';
const outDigest = (d1, d4, d5) => "SELECT md5(coalesce((SELECT string_agg(concat_ws('|', " + OLD_COLS + "), chr(10) ORDER BY batch_id, source_row_number) FROM (SELECT " + OLD_COLS +
  " FROM staging.fc_planning_new_candidate('" + d1 + "', '" + d4 + "', '" + d5 + "')) z), '')) || ':' || (SELECT count(*) FROM staging.fc_planning_new_candidate('" + d1 + "', '" + d4 + "', '" + d5 + "'))";
const OLD_D4 = Object.freeze({
  RAW_STAGING_ONLY: { status: 'CANDIDATE', description: 'planning uses the FC copy exactly NEW; blank is NOT defaulted to NEW' },
  DERIVE_FROM_LISTING: { status: 'CANDIDATE', description: 'derive from listing for bound rows; drift held; unbound -> review set (recommended candidate)' }
});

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
  if (!Number.isInteger(port) || !(port === 55432 || (port >= PORT_LO && port <= PORT_HI))) throw new Error('ARG --port must be ' + PORT_LO + '..' + PORT_HI + ' (r_d2_4b slot) or 55432 (integrator)');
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
const logFile = path.join(logDir, 'r_d2_4b.' + stamp + '.log');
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
  const r = spawnSync(psqlPath, ['-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1', '-1', '-d', url, '-f', '-'], { env: psqlEnv, input: Buffer.from(sql, 'utf8'), stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { ok: r.status === 0 && !r.error, out: (r.stdout || '') + (r.stderr || '') };
}
function qa(url, sql) { const r = spawnSync(psqlPath, ['-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', url, '-c', sql], { env: psqlEnv, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 64 * 1024 * 1024 }); return { ok: r.status === 0, out: ((r.stdout || '') + (r.stderr || '')).trim() }; }
function qj(url, sql) { const r = qa(url, "SELECT coalesce(json_agg(t), '[]'::json) FROM (" + sql + ') t'); if (!r.ok) throw new Error('QUERY_FAILED ' + r.out.slice(0, 400)); return JSON.parse(r.out); }
function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }
function pidAlive(pid) {
  if (!pid) return false;
  const r = spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, env: childEnv });
  return new RegExp('"' + pid + '"').test(r.stdout || '');
}
function postmasterPid(dataDir) { try { return Number(fs.readFileSync(path.join(dataDir, 'postmaster.pid'), 'utf8').split(/\r?\n/)[0]); } catch (e) { return 0; } }
const NL = String.fromCharCode(10);
const errLines = (out) => out.trim().split(NL).filter((l) => /ERROR/.test(l)).join(' ').slice(0, 400);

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

// ------------------------------------------------------------------------------------------------ TS side (the decided rule)
let TS = null;
async function loadTs() {
  const C = await import(pathToFileURL(path.join(LOCAL, 'fc', 'src', 'condition.ts')).href);
  const Rc = await import(pathToFileURL(path.join(LOCAL, 'fc', 'src', 'reconcile.ts')).href);
  TS = { C, Rc };
}
function tsDecision(f) { return TS.C.resolveFcCondition(FX.tsRow(f), FX.listingView(f.batch)); }
/** expected planning set under 4B (fixture expectation, itself checked against condition.ts in S02) */
function expected4bSet() { return FX.FC_ROWS.filter((f) => f.expect.status === 'RESOLVED' && f.expect.eff === 'NEW').map((f) => f.forecast_id); }

// ------------------------------------------------------------------------------------------------ DB 1 scenarios
function scen(id, name, fn) {
  const t0 = Date.now();
  try { const r = fn(); steps.push({ name: 'SCENARIO ' + id + ' ' + name, status: r.ok ? 'PASS' : 'FAIL', detail: r.detail, ms: Date.now() - t0 }); log((r.ok ? 'PASS ' : 'FAIL ') + 'SCENARIO ' + id + ' ' + name + '  ' + r.detail); }
  catch (e) { steps.push({ name: 'SCENARIO ' + id + ' ' + name, status: 'FAIL', detail: String(e && e.stack || e).slice(0, 600) }); log('FAIL SCENARIO ' + id + ' ' + name + '  ' + String(e && e.message || e)); }
}

function runDb1(url, has0032) {
  const ids = (d1, d4, d5) => qj(url, "SELECT forecast_id FROM staging.fc_planning_new_candidate('" + d1 + "', '" + d4 + "', '" + d5 + "') WHERE batch_id LIKE 'SYN4B-%'").map((r) => r.forecast_id);
  const want = expected4bSet();

  scen('S00', 'six decisions OPEN, active view empty, real data 0 (no AUTHORIZED_EXPORT batch), approved column types 0', () => {
    const open = val(url, "SELECT count(*) FROM staging.v_six_decision_status WHERE status = 'OPEN'");
    const sel = val(url, 'SELECT count(*) FROM staging.six_option_selection WHERE selected_option IS NOT NULL');
    const act = val(url, 'SELECT count(*) FROM staging.v_fc_planning_new_active');
    const real = val(url, "SELECT count(*) FROM raw.import_batch WHERE data_authorization <> 'SYNTHETIC_ONLY' OR NOT is_synthetic");
    const appr = val(url, 'SELECT count(*) FROM staging.column_type_approval');
    return { ok: open === '6' && sel === '0' && act === '0' && real === '0' && appr === '0', detail: 'open ' + open + ' selected ' + sel + ' active rows ' + act + ' real batches ' + real + ' type approvals ' + appr };
  });

  scen('S01', 'R-D2 acceptance: some non-REJECTED A-D4 option gives exactly the 4B planning set of condition.ts (D1=RETAIN, D5=NORMALIZE)', () => {
    const opts = qj(url, "SELECT option_code, option_status FROM staging.six_option_catalog WHERE decision_id = 'A-D4' AND option_status <> 'REJECTED' ORDER BY option_code");
    const lines = []; let any = false;
    for (const o of opts) {
      let got; try { got = ids('RETAIN', o.option_code, 'NORMALIZE'); } catch (e) { lines.push(o.option_code + ': ' + e.message.slice(0, 120)); continue; }
      const d = diffOf(want, got);
      const okOpt = d.missing.length === 0 && d.extra.length === 0;
      if (okOpt) any = true;
      lines.push(o.option_code + ' [' + o.option_status + '] ' + (okOpt ? '== 4B' : 'NOT 4B: missing ' + JSON.stringify(d.missing) + ' extra ' + JSON.stringify(d.extra)));
    }
    return { ok: any, detail: 'want ' + JSON.stringify(sorted(want)) + ' | ' + lines.join(' | ') };
  });

  if (!has0032) {
    step('SCENARIO S02..S12 need migration ' + MIG, 'FAIL', 'MIGRATION_0032_ABSENT: no A-D4 option and no per-row view implement 4B yet (R-D2 reproduced, see S01)');
    return;
  }

  const rows = qj(url, "SELECT * FROM staging.fc_condition_4b('RETAIN') WHERE batch_id LIKE 'SYN4B-%' ORDER BY batch_id, source_row_number");
  const byId = new Map(rows.map((r) => [r.forecast_id, r]));

  scen('S02', 'per-row parity: staging.fc_condition_4b(RETAIN) == fc/src/condition.ts resolveFcCondition on every fixture row (status, effective, basis, 4B marker, RC-5 marker, reason); DB-only states == their expectation', () => {
    const bad = []; let compared = 0, dbOnly = 0;
    for (const f of FX.FC_ROWS) {
      const s = byId.get(f.forecast_id);
      if (!s) { bad.push(f.forecast_id + ' no SQL row'); continue; }
      const sq = { status: s.condition_status, eff: s.effective_condition, basis: s.condition_basis, compat: s.compat_marker, lmark: s.listing_marker, reason: s.reason };
      if (JSON.stringify(sq) !== JSON.stringify(f.expect)) bad.push(f.forecast_id + ' SQL ' + JSON.stringify(sq) + ' != expect ' + JSON.stringify(f.expect));
      if (f.dbOnly) { dbOnly++; continue; }
      const t = tsDecision(f); compared++;
      const tv = { status: t.status, eff: t.effective_condition, basis: t.basis, compat: t.compat_marker, lmark: t.listing_marker, reason: t.reason };
      if (JSON.stringify(sq) !== JSON.stringify(tv)) bad.push(f.forecast_id + ' SQL ' + JSON.stringify(sq) + ' != TS ' + JSON.stringify(tv));
      if (s.condition_rule_version !== TS.C.FC_CONDITION_RULE_VERSION) bad.push(f.forecast_id + ' rule_version ' + s.condition_rule_version);
    }
    return { ok: bad.length === 0 && compared >= 30 && rows.length === FX.FC_ROWS.length, detail: 'rows ' + rows.length + ', TS-compared ' + compared + ', DB-only ' + dbOnly + (bad.length ? ' | ' + bad.join(' | ') : '') };
  });

  scen('S03', '4B: trusted blank + unbound -> effective NEW, basis + marker LEGACY_BLANK_FC_DEFAULT, raw blank kept exactly (NULL / empty / whitespace / U+3000 / no cell); raw landing unchanged by reads', () => {
    const before = val(url, DATA_RAW);
    const blank = FX.FC_ROWS.filter((f) => f.expect.compat === 'LEGACY_BLANK_FC_DEFAULT');
    const bad = [];
    for (const f of blank) {
      const s = byId.get(f.forecast_id);
      const raw = f.noCells ? null : (f.inventory_condition === undefined ? null : f.inventory_condition);
      if (!(s.effective_condition === 'NEW' && s.compat_marker === 'LEGACY_BLANK_FC_DEFAULT' && s.condition_basis === 'LEGACY_BLANK_FC_DEFAULT' && s.src_inventory_condition === raw)) bad.push(f.forecast_id + ' ' + JSON.stringify(s));
    }
    const p = qj(url, "SELECT forecast_id, compat_marker, condition_basis, src_inventory_condition FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE') WHERE batch_id LIKE 'SYN4B-%'");
    for (const f of blank) { const r = p.find((x) => x.forecast_id === f.forecast_id); if (!r || r.compat_marker !== 'LEGACY_BLANK_FC_DEFAULT') bad.push(f.forecast_id + ' planning row without the 4B marker'); }
    const explicit = p.filter((x) => x.condition_basis !== 'LEGACY_BLANK_FC_DEFAULT' && x.compat_marker !== null);
    const after = val(url, DATA_RAW);
    return { ok: bad.length === 0 && blank.length >= 7 && explicit.length === 0 && before === after, detail: blank.length + ' blank unbound rows; marker only on 4B rows (others ' + explicit.length + '); raw digest unchanged ' + (before === after) + (bad.length ? ' | ' + bad.join(' | ') : '') };
  });

  scen('S04', 'missing column / missing listing source -> UNKNOWN (never NEW, never blank) and in NO option set of any A-D4 option', () => {
    const unk = FX.FC_ROWS.filter((f) => /COLUMN_MISSING|COLUMN_DUPLICATED|SOURCE_MISSING|UNRESOLVED|AMBIGUOUS/.test(f.expect.reason || '')).map((f) => f.forecast_id);
    const bad = [];
    for (const id of unk) { const s = byId.get(id); if (s.condition_status !== 'UNKNOWN' || s.effective_condition !== null) bad.push(id + ' ' + s.condition_status + '/' + s.effective_condition); }
    for (const d4 of ['RAW_STAGING_ONLY', 'DERIVE_FROM_LISTING', 'DERIVE_FROM_LISTING_4B']) for (const d5 of ['RETAIN', 'NORMALIZE', 'DERIVE_WITH_REVIEW_RECORD']) for (const d1 of ['RETAIN', 'NORMALIZE']) {
      const got = ids(d1, d4, d5); const leak = got.filter((x) => unk.indexOf(x) >= 0); if (leak.length) bad.push(d1 + '/' + d4 + '/' + d5 + ' leaks ' + leak.join(','));
    }
    return { ok: bad.length === 0 && unk.length === 7, detail: 'UNKNOWN rows ' + unk.join(',') + (bad.length ? ' | ' + bad.join(' | ') : '') };
  });

  scen('S05', 'REVIEW_REQUIRED (any spelling) never planned: invariant view over 2 D1 x 3 D4 (non-REJECTED) x 3 D5 = 18 sets, 0 leaked; per-row EXCLUDED', () => {
    const inv = qj(url, 'SELECT d1, d4, d5, review_required_like_rows, leaked_into_planning FROM staging.v_six_invariant_review_required');
    const leaked = inv.reduce((s, r) => s + Number(r.leaked_into_planning), 0);
    const d4s = [...new Set(inv.map((r) => r.d4))].sort();
    const rr = FX.FC_ROWS.filter((f) => f.expect.reason === 'FC_REVIEW_REQUIRED').map((f) => f.forecast_id);
    const excl = rr.filter((id) => byId.get(id).condition_status === 'EXCLUDED');
    return { ok: inv.length === 18 && leaked === 0 && d4s.join(',') === 'DERIVE_FROM_LISTING,DERIVE_FROM_LISTING_4B,RAW_STAGING_ONLY' && excl.length === rr.length && rr.length >= 3,
      detail: 'combinations ' + inv.length + ' (D4 ' + d4s.join(',') + '), leaked ' + leaked + ', review-like rows staged ' + (inv[0] && inv[0].review_required_like_rows) + ', fixture REVIEW rows EXCLUDED ' + excl.length + '/' + rr.length };
  });

  scen('S06', 'Like New is never swallowed: explicit LIKE_NEW (incl. padded / lower / dotless-i spelling) stays LIKE_NEW and is in no NEW set; a bound LIKE_NEW listing stays LIKE_NEW', () => {
    const ln = FX.FC_ROWS.filter((f) => f.expect.eff === 'LIKE_NEW').map((f) => f.forecast_id);
    const bad = ln.filter((id) => byId.get(id).effective_condition !== 'LIKE_NEW').map((id) => id + ' ' + byId.get(id).effective_condition);
    const got = ids('RETAIN', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE').concat(ids('RETAIN', 'DERIVE_FROM_LISTING_4B', 'RETAIN'), ids('NORMALIZE', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE'));
    const leak = got.filter((x) => ln.indexOf(x) >= 0);
    return { ok: bad.length === 0 && leak.length === 0 && ln.length >= 4, detail: 'LIKE_NEW rows ' + ln.join(',') + ' leak ' + JSON.stringify(leak) + (bad.length ? ' | ' + bad.join(' | ') : '') };
  });

  scen('S07', 'FC-A unchanged: the unique equal pair (unbound blank 100 + BOUND New 100.000) is two NEW rows here, no quantity column in SQL; fc/src/reconcile.ts counts it ONCE (FC_A_UNIQUE_EQUAL_PAIR, 100)', () => {
    const p = qj(url, "SELECT forecast_id, condition_basis, compat_marker FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE') WHERE forecast_id IN ('SYN4B-FC-21', 'SYN4B-FC-22') ORDER BY forecast_id");
    const res = val(url, "SELECT pg_get_function_result('staging.fc_planning_new_candidate(text, text, text)'::regprocedure)");
    const noQty = !/qty|quantity|total_fc|jan|sum/i.test(res);
    const pair = FX.FC_ROWS.filter((f) => f.forecast_id === 'SYN4B-FC-21' || f.forecast_id === 'SYN4B-FC-22').map((f) => Object.assign(FX.tsRow(f), {}));
    const ctx = { companies: new Set([FX.SCOPE.company]), sites: new Set([FX.SCOPE.company + '|' + FX.SCOPE.country + '|' + FX.SCOPE.marketplace]), skus: new Set(['SYN4B-SKU-E']), snapshot_seq: new Map([['SYN4B-B1', 1]]) };
    const rep = TS.Rc.reconcileFcQuantities(pair, FX.listingView('SYN4B-B1'), ctx);
    const k = rep.keys[0];
    const okTs = rep.keys.length === 1 && k.status === 'PROMOTABLE' && k.quantity_rule === TS.Rc.FC_A_UNIQUE_EQUAL_PAIR && k.promotable_qty === '100' && k.counted_rows.length === 2;
    const okSql = p.length === 2 && p[0].compat_marker === 'LEGACY_BLANK_FC_DEFAULT' && p[1].condition_basis === 'TRUSTED_LISTING';
    return { ok: okTs && okSql && noQty, detail: 'SQL rows ' + JSON.stringify(p) + '; SQL result has no quantity column ' + noQty + '; TS keys ' + rep.keys.length + ' status ' + (k && k.status) + ' rule ' + (k && k.quantity_rule) + ' qty ' + (k && k.promotable_qty) };
  });

  scen('S08', 'the 4B option set == the 4B rows of condition.ts with D5=NORMALIZE; D5=RETAIN only removes the non-canonical binding row (no row is added by any D5 option)', () => {
    const n = ids('RETAIN', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE'), r = ids('RETAIN', 'DERIVE_FROM_LISTING_4B', 'RETAIN'), d = ids('RETAIN', 'DERIVE_FROM_LISTING_4B', 'DERIVE_WITH_REVIEW_RECORD');
    const dr = diffOf(n, r);
    return { ok: same(n, want) && same(d, n) && dr.extra.length === 0 && JSON.stringify(dr.missing) === JSON.stringify(['SYN4B-FC-27']), detail: 'NORMALIZE == 4B ' + same(n, want) + '; DERIVE_WITH_REVIEW_RECORD == NORMALIZE ' + same(d, n) + '; RETAIN removes ' + JSON.stringify(dr.missing) + ' adds ' + JSON.stringify(dr.extra) };
  });

  scen('S09', 'old options untouched in behaviour: RAW_STAGING_ONLY / DERIVE_FROM_LISTING still give the 0007 sets (no unbound row), carry no 4B marker', () => {
    const raw = ids('RETAIN', 'RAW_STAGING_ONLY', 'NORMALIZE'), der = ids('RETAIN', 'DERIVE_FROM_LISTING', 'NORMALIZE');
    const mk = val(url, "SELECT count(*) FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'NORMALIZE') WHERE compat_marker IS NOT NULL OR condition_basis IS NOT NULL");
    const unboundIn = raw.concat(der).filter((x) => { const f = FX.FC_ROWS.find((y) => y.forecast_id === x); return f && !String(f.marketplace_sku_id || '').trim(); });
    return { ok: unboundIn.length === 0 && mk === '0' && !same(der, want), detail: 'RAW ' + JSON.stringify(sorted(raw)) + ' DERIVE ' + JSON.stringify(sorted(der)) + ' marker rows ' + mk };
  });

  scen('S10', 'catalog: DERIVE_FROM_LISTING_4B CANDIDATE; the two old A-D4 options CANDIDATE_NOT_RECOMMENDED with their 0007 text kept as prefix; other decisions unchanged; nothing selected', () => {
    const c = qj(url, "SELECT option_code, option_status, description FROM staging.six_option_catalog WHERE decision_id = 'A-D4' ORDER BY option_code");
    const by = new Map(c.map((r) => [r.option_code, r]));
    const n4 = by.get('DERIVE_FROM_LISTING_4B');
    const oldOk = Object.entries(OLD_D4).every(([k, v]) => by.get(k) && by.get(k).option_status === 'CANDIDATE_NOT_RECOMMENDED' && by.get(k).description.startsWith(v.description));
    const others = val(url, "SELECT count(*) || '/' || count(*) FILTER (WHERE option_status = 'CANDIDATE') FROM staging.six_option_catalog WHERE decision_id <> 'A-D4'");
    const sel = val(url, 'SELECT count(*) FROM staging.six_option_selection WHERE selected_option IS NOT NULL');
    return { ok: c.length === 3 && n4 && n4.option_status === 'CANDIDATE' && /LEGACY_BLANK_FC_DEFAULT/.test(n4.description) && oldOk && others === '15/10' && sel === '0', detail: JSON.stringify(c.map((r) => r.option_code + ':' + r.option_status)) + ' other decisions rows/candidates ' + others + ' selected ' + sel };
  });

  scen('S11', 'fail-closed: an OPEN (NULL) option returns 0 rows; an unknown / rejected D4 or D1 raises SIX_OPTION_NOT_PLANNABLE (planning and per-row function)', () => {
    const nul = val(url, "SELECT count(*) FROM staging.fc_planning_new_candidate('RETAIN', NULL, 'NORMALIZE')");
    const e1 = qa(url, "SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_5X', 'NORMALIZE')");
    const e2 = qa(url, "SELECT * FROM staging.fc_condition_4b('DERIVE')");
    const e3 = qa(url, 'SELECT * FROM staging.fc_condition_4b(NULL)');
    const ok = nul === '0' && !e1.ok && /SIX_OPTION_NOT_PLANNABLE/.test(e1.out) && !e2.ok && /SIX_OPTION_NOT_PLANNABLE/.test(e2.out) && !e3.ok && /SIX_OPTION_NOT_PLANNABLE/.test(e3.out);
    return { ok, detail: 'NULL option rows ' + nul + '; unknown D4 refused ' + !e1.ok + '; bad D1 refused ' + !e2.ok + '; NULL D1 refused ' + !e3.ok };
  });

  scen('S12', 'blank / trim / upper parity with ECMAScript: staging.km_js_trim / km_js_upper vs String.prototype.trim / toUpperCase; km_js_trim(x) = \'\' <=> staging.km_is_missing(x)', () => {
    const WS = [9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279];
    const NOT_WS = [133, 6158, 8203, 8204, 8205, 8288];   // not removed by ECMAScript trim
    const cases = [];
    for (const c of WS) cases.push([c, 'NEW', c], [c], [c, c]);
    for (const c of NOT_WS) cases.push([c, 'NEW'], [c]);
    cases.push(['new'], ['l', 305, 'ke_new'], ['bound', 32], ['r', 101, 'view_required'], [383, 'x'], ['Like_New', 12288], []);
    const toJs = (parts) => parts.map((p) => typeof p === 'number' ? String.fromCharCode(p) : p).join('');
    const toSql = (parts) => parts.length === 0 ? "''" : parts.map((p) => typeof p === 'number' ? 'chr(' + p + ')' : "'" + p + "'").join(' || ');
    const sql = 'SELECT i, staging.km_js_trim(s) AS tr, staging.km_js_upper(staging.km_js_trim(s)) AS up, staging.km_is_missing(s) AS miss FROM (VALUES ' + cases.map((c, i) => '(' + i + ', ' + toSql(c) + ')').join(', ') + ') v(i, s) ORDER BY i';
    const got = qj(url, sql);
    const bad = [];
    cases.forEach((c, i) => {
      const s = toJs(c), g = got[i];
      const t = s.trim(), uJs = t.toUpperCase();
      if (g.tr !== t) bad.push(i + ' trim ' + JSON.stringify(g.tr) + ' != ' + JSON.stringify(t));
      if (g.miss !== (t === '')) bad.push(i + ' km_is_missing ' + g.miss);
      const canon = ['NEW', 'LIKE_NEW', 'BOUND', 'REVIEW_REQUIRED'];
      if (canon.includes(uJs) !== canon.includes(g.up) || (canon.includes(uJs) && uJs !== g.up)) bad.push(i + ' upper ' + JSON.stringify(g.up) + ' vs JS ' + JSON.stringify(uJs));
    });
    return { ok: bad.length === 0 && got.length === cases.length, detail: cases.length + ' strings (' + WS.length + ' ECMAScript whitespace code points, ' + NOT_WS.length + ' look-alikes)' + (bad.length ? ' | ' + bad.slice(0, 8).join(' | ') : '') };
  });
}

// ------------------------------------------------------------------------------------------------ DB 2 migration proof
async function migrationProof(migs) {
  const name = 'km_disposable_rd2mig_' + stamp.slice(0, 14);
  const url = await createDb(name);
  if (!url) return;
  const f = migs.find((x) => path.basename(x) === MIG + '.up.sql');
  const pre = migs.filter((x) => path.basename(x) < MIG), post = migs.filter((x) => path.basename(x) > MIG + '.up.sql');
  if (!upAll(url, pre, 'MP ')) return;
  const ld = sqlIn(url, FX.sqlLoad());
  if (!ld.ok) { step('MP fixture load (pre-0032 rows)', 'FAIL', errLines(ld.out)); return; }
  // synthetic selections written BEFORE 0032 (disposable DB only; reset to OPEN at the end)
  const at = '2026-12-20 10:00:00+08';
  const selSql = (d, o) => "UPDATE staging.six_option_selection SET selected_option = " + (o ? "'" + o + "'" : 'NULL') + ", selected_by = " + (o ? "'SYN-ENGINEER-JB'" : 'NULL') + ", selected_at = " + (o ? "'" + at + "'" : 'NULL') + " WHERE decision_id = '" + d + "'";
  for (const [d, o] of [['A-D1', 'RETAIN'], ['A-D4', 'DERIVE_FROM_LISTING'], ['A-D5', 'NORMALIZE']]) { const r = qa(url, selSql(d, o)); if (!r.ok) { step('MP synthetic pre-0032 selection ' + d, 'FAIL', r.out); return; } }
  const fpq = () => val(url, FINGERPRINT);
  const snap = () => ({ raw: val(url, DATA_RAW), sel: val(url, DATA_SEL), cat: val(url, DATA_CAT), catNotD4: val(url, DATA_CAT_NOT_D4),
    outRaw: val(url, outDigest('RETAIN', 'RAW_STAGING_ONLY', 'NORMALIZE')), outDer: val(url, outDigest('RETAIN', 'DERIVE_FROM_LISTING', 'RETAIN')), outDerN: val(url, outDigest('NORMALIZE', 'DERIVE_FROM_LISTING', 'NORMALIZE')),
    active: val(url, "SELECT md5(coalesce(string_agg(forecast_id, ',' ORDER BY batch_id, source_row_number), '')) || ':' || count(*) FROM staging.v_fc_planning_new_active") });
  const fp0 = fpq(), s0 = snap();
  step('MP1 pre-0032 state recorded (0001..0031, fixture rows, selections D1/D4/D5 written)', 'PASS', 'fp ' + fp0 + ' active ' + s0.active + ' raw ' + s0.raw.slice(0, 40));

  const u1 = up(url, f);
  const fp1 = fpq(), s1 = snap();
  step('MP2 UP ' + MIG + ' over pre-0032 rows: catalog changes; raw rows, selections, other decisions and the 0007 option outputs + active view unchanged',
    u1.r.ok && fp1 !== fp0 && s1.raw === s0.raw && s1.sel === s0.sel && s1.catNotD4 === s0.catNotD4 && s1.cat !== s0.cat && s1.outRaw === s0.outRaw && s1.outDer === s0.outDer && s1.outDerN === s0.outDerN && s1.active === s0.active ? 'PASS' : 'FAIL',
    'fp ' + fp0.slice(0, 12) + ' -> ' + fp1.slice(0, 12) + ' raw eq ' + (s1.raw === s0.raw) + ' sel eq ' + (s1.sel === s0.sel) + ' non-D4 catalog eq ' + (s1.catNotD4 === s0.catNotD4) + ' old outputs eq ' + (s1.outRaw === s0.outRaw && s1.outDer === s0.outDer && s1.outDerN === s0.outDerN) + ' active eq ' + (s1.active === s0.active) + (u1.r.ok ? '' : ' ' + errLines(u1.r.out)));

  const d1 = down(url, f, null);
  const fp2 = fpq(), s2 = snap();
  step('MP3 DOWN ' + MIG + ': catalog fingerprint = pre-0032 exactly; every pre-0032 row (raw, selection, the whole option catalog incl. A-D4 texts) and every 0007 output identical',
    d1.r.ok && fp2 === fp0 && JSON.stringify(s2) === JSON.stringify(s0) ? 'PASS' : 'FAIL', 'fp equal ' + (fp2 === fp0) + ' data equal ' + (JSON.stringify(s2) === JSON.stringify(s0)) + (d1.r.ok ? '' : ' ' + errLines(d1.r.out)));

  const dr = qa(url, "UPDATE staging.six_option_catalog SET description = description || ' (SYN drift)' WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING'");
  const u2 = up(url, f);
  const fpD = fpq(), catD = val(url, DATA_CAT);
  const rv = qa(url, "UPDATE staging.six_option_catalog SET description = '" + OLD_D4.DERIVE_FROM_LISTING.description + "' WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING'");
  step('MP4 counterexample: a drifted A-D4 catalog text makes UP refuse (UP_REFUSED_SIX_D4_CATALOG_DRIFT), nothing applied; text restored after',
    dr.ok && !u2.r.ok && /UP_REFUSED_SIX_D4_CATALOG_DRIFT/.test(u2.r.out) && fpD === fp0 && catD !== s0.cat && rv.ok && val(url, DATA_CAT) === s0.cat ? 'PASS' : 'FAIL', 'psql ok=' + u2.r.ok + ' ' + errLines(u2.r.out));

  const u3 = up(url, f);
  const fp3 = fpq(), s3 = snap();
  step('MP5 UP ' + MIG + ' again: same catalog fingerprint and same rows as MP2', u3.r.ok && fp3 === fp1 && JSON.stringify(s3) === JSON.stringify(s1) ? 'PASS' : 'FAIL', 'fp equal ' + (fp3 === fp1) + ' data equal ' + (JSON.stringify(s3) === JSON.stringify(s1)) + (u3.r.ok ? '' : ' ' + errLines(u3.r.out)));

  const sel4 = qa(url, selSql('A-D4', 'DERIVE_FROM_LISTING_4B'));
  const act4 = qj(url, 'SELECT forecast_id, compat_marker FROM staging.v_fc_planning_new_active');
  const want = expected4bSet();
  const actIds = act4.map((r) => r.forecast_id);
  const markerOk = act4.filter((r) => r.compat_marker === 'LEGACY_BLANK_FC_DEFAULT').length === FX.FC_ROWS.filter((x) => x.expect.compat === 'LEGACY_BLANK_FC_DEFAULT').length;
  step('MP6 a synthetic selection of DERIVE_FROM_LISTING_4B is accepted by the guard; the active view then follows 4B (D1=RETAIN, D5=NORMALIZE) with the marker visible',
    sel4.ok && same(actIds, want) && markerOk ? 'PASS' : 'FAIL', 'active ' + JSON.stringify(sorted(actIds)) + ' marker rows ok ' + markerOk + (sel4.ok ? '' : ' ' + sel4.out));
  const fpS = fpq(), selS = val(url, DATA_SEL);
  const d2 = down(url, f, null);
  step('MP7 DOWN refused while A-D4 = DERIVE_FROM_LISTING_4B is selected (DOWN_REFUSED_SIX_4B_SELECTED); catalog and selection unchanged',
    !d2.r.ok && /DOWN_REFUSED_SIX_4B_SELECTED/.test(d2.r.out) && fpq() === fpS && val(url, DATA_SEL) === selS ? 'PASS' : 'FAIL', 'psql ok=' + d2.r.ok + ' ' + errLines(d2.r.out));
  // put the pre-0032 selection back (same value and timestamp), then down must restore the pre-0032 state exactly
  qa(url, selSql('A-D4', 'DERIVE_FROM_LISTING'));
  const d3 = down(url, f, null);
  const fp4 = fpq(), s4 = snap();
  step('MP8 with the pre-0032 selection restored, DOWN works and the state equals MP1 again; UP again equals MP2',
    d3.r.ok && fp4 === fp0 && JSON.stringify(s4) === JSON.stringify(s0) && up(url, f).r.ok && fpq() === fp1 && JSON.stringify(snap()) === JSON.stringify(s1) ? 'PASS' : 'FAIL', 'fp equal ' + (fp4 === fp0) + ' data equal ' + (JSON.stringify(s4) === JSON.stringify(s0)) + (d3.r.ok ? '' : ' ' + errLines(d3.r.out)));

  // reset the synthetic selections (six OPEN again), then everything after 0032, full down with flags, C's t90
  for (const d of ['A-D1', 'A-D4', 'A-D5']) qa(url, selSql(d, null));
  const open = val(url, "SELECT count(*) FROM staging.v_six_decision_status WHERE status = 'OPEN'");
  if (post.length && !upAll(url, post, 'MP ')) return;
  let downOk = true;
  for (const x of migs.slice().reverse()) {
    const id = path.basename(x).replace('.up.sql', '');
    const { r } = down(url, x, FLAG_OF[id] || null);
    if (!r.ok) { step('MP DOWN ' + id, 'FAIL', r.out.trim().slice(0, 800)); downOk = false; break; }
  }
  if (downOk) {
    const t = psql(url, [['-f', path.join(C_DB, 'tests', 't00_helpers.sql')], ['-f', path.join(C_DB, 'tests', 't90_after_full_down.sql')]]);
    const passes = (t.out.match(/PASS: /g) || []).length;
    step("MP9 six OPEN after the reset (" + open + "/6); full DOWN of every migration; EMPTY after (C's t90, " + passes + ' assertions)', open === '6' && t.ok && passes === 3 ? 'PASS' : 'FAIL', t.ok ? '' : t.out.trim().slice(0, 800));
  } else step('MP9 full down', 'FAIL', 'see MP DOWN');
  dropDb(name);
}

async function main() {
  log('r_d2_4b.test ' + stamp + ' node ' + process.version + ' launcher sha256 ' + sha256File(LAUNCHER));
  const own = ['persist/tests/r_d2_4b.test.cjs', 'persist/tests/r_d2_4b_fixture.cjs', 'fc/src/condition.ts', 'fc/src/reconcile.ts', 'db/migrations/0007_six_column_candidates.up.sql', 'db/migrations/0007_six_column_candidates.down.sql'];
  for (const x of own) log('file ' + x + ' sha256 ' + sha256File(path.join(LOCAL, x)));
  const Wm = await import(pathToFileURL(path.join(__dirname, 'world.ts')).href);
  const migs = Wm.migrationPlan(LOCAL).up.map((st) => st.up);
  const has0032 = migs.some((x) => path.basename(x) === MIG + '.up.sql');
  log('migration order (' + migs.length + '): ' + migs.map((x) => path.basename(x).replace('.up.sql', '')).join(', '));
  if (has0032) { const f = migs.find((x) => path.basename(x) === MIG + '.up.sql'); log(MIG + '.up.sql sha256 ' + sha256File(f) + ' down sha256 ' + sha256File(f.replace('.up.sql', '.down.sql'))); }
  else log(MIG + ' NOT in the migration plan (pre-fix run)');
  await loadTs();
  startPg();
  const pre = psql(state.adminUrl, [['-A', '-t'], ['-c', "SELECT 'KMPRE' || chr(31) || version() || chr(31) || host(inet_server_addr()) || chr(31) || current_setting('listen_addresses') || chr(31) || encode(textsend(current_setting('data_directory')), 'hex')"]]);
  const m = pre.out.match(/KMPRE\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\r\n]*)/);
  if (!pre.ok || !m || m[2] !== '127.0.0.1' || m[3] !== '127.0.0.1' || !KMSP.matchServerDataDir(KMSP.hexField(m[4]) || Buffer.alloc(0), state.data).ok) { step('PREFLIGHT loopback + pg-test data dir', 'FAIL', pre.out.trim()); return; }
  step('PREFLIGHT loopback + pg-test data dir', 'PASS', 'server "' + m[1].trim() + '" addr ' + m[2] + ' listen_addresses ' + m[3]);
  const dbName = 'km_disposable_rd2_' + stamp.slice(0, 14);
  const url = await createDb(dbName);
  if (!url) return;
  if (upAll(url, migs, '')) {
    const ld = sqlIn(url, FX.sqlLoad());
    step('fixture load (' + FX.FC_ROWS.length + ' FC rows, ' + FX.LISTINGS.length + ' listing rows, ' + FX.BATCHES.length + ' synthetic batches)', ld.ok ? 'PASS' : 'FAIL', ld.ok ? '' : errLines(ld.out));
    if (ld.ok) runDb1(url, has0032);
  }
  dropDb(dbName);
  if (has0032) await migrationProof(migs);
}

let finished = false;
async function finish(code) {
  if (finished) return; finished = true;
  try { if (state.started) for (const d of state.dbs.slice()) dropDb(d); } catch (e) { step('DROP DATABASE', 'FAIL', String(e)); }
  try { stopPg(); } catch (e) { step('CLEANUP pg', 'FAIL', String(e)); }
  const bad = steps.filter((s) => s.status !== 'PASS');
  const scen = steps.filter((s) => s.name.startsWith('SCENARIO ') || s.name.startsWith('MP'));
  const summary = { suite: 'r_d2_4b', stamp, pg_version: state.version, port: args.port, pg_root: args['pg-root'], run_dir: state.run, steps: steps.length, failed: bad.length,
    scenarios: { pass: scen.filter((s) => s.status === 'PASS').length, fail: scen.filter((s) => s.status === 'FAIL').length, skip: scen.filter((s) => s.status === 'SKIP').length },
    guarantee: 'local synthetic rows only: the A-D4 candidate option DERIVE_FROM_LISTING_4B and staging.fc_condition_4b agree with fc/src/condition.ts on these rows; six selections stay OPEN; NOT Live data, NOT a type or data acceptance, NOT business FK / RLS / Supabase',
    steps_detail: steps };
  fs.writeFileSync(path.join(logDir, 'r_d2_4b.' + stamp + '.summary.json'), JSON.stringify(summary, null, 2) + '\n');
  log('SUMMARY steps=' + steps.length + ' failed=' + bad.length + ' scenarios pass=' + summary.scenarios.pass + ' fail=' + summary.scenarios.fail + ' skip=' + summary.scenarios.skip + (code ? ' (forced exit ' + code + ')' : ''));
  log('# r_d2_4b total ' + steps.length + ' pass ' + (steps.length - bad.length) + ' fail ' + bad.length);
  process.exit(code || (bad.length ? 1 : 0));
}
const timer = setTimeout(() => { step('OVERALL TIMEOUT ' + args.timeout + ' ms', 'FAIL', 'hung promise or stuck step'); finish(1); }, args.timeout);
main().then(() => { clearTimeout(timer); return finish(0); }, (e) => { clearTimeout(timer); step('MAIN', 'FAIL', String(e && e.stack || e)); return finish(1); });
