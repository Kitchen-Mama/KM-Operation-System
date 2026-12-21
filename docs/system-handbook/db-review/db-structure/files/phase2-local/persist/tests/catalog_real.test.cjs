#!/usr/bin/env node
'use strict';
/*
 * catalog_real.test.cjs - lane F, round h (2026-12-19): REAL disposable-DB catalog vs the STATIC schema coverage.
 *
 *   node persist/tests/catalog_real.test.cjs --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --port <55820..55829 | 55432>
 *        [--log-dir <abs dir>] [--out-dir <abs dir for the report files>] [--timeout-ms <n, default 900000>]
 *
 *   1. Static parse: tools/schema/schema_coverage.cjs over EVERY migration found at run time (db/migrations + persist/migrations;
 *      the list is read from the directories, never hard-coded; 0019-style number gaps are allowed, duplicate numbers and a
 *      missing .down.sql twin refuse the run, same rule as world.ts migrationPlan).
 *   2. Own disposable PostgreSQL through tools/pg/pg-disposable.cjs (127.0.0.1 only, new run dir under --pg-root), exact data-dir
 *      PREFLIGHT (hex of data_directory vs the launcher marker), one database, ALL migrations applied in order, each recorded in
 *      audit.schema_migrations.
 *   3. Lane E's catalog_query.sql (unchanged copy in tools/schema/) + catalog_indexes.sql dump the real catalog.
 *   4. tools/schema/catalog_compare.cjs cross-checks tables, columns, types, NOT NULL, PK / UNIQUE / FK / CHECK, unique indexes, RLS,
 *      policies, migration set and the 2,306 source-column classification. Any UNEXPLAINED difference fails (exit 1).
 *   5. Negative controls on the SAME disposable DB (only there): add a column, drop a FK, change a column type, rename a mapped core
 *      column. Each must be reported as UNEXPLAINED by the comparator, and the catalog must compare clean again after the revert.
 *   6. Cleanup (database drop, server stop, run dir removed, port free, root as found). A cleanup failure is a FAIL.
 *
 * Local synthetic catalog only: no Live data, no business rows, no network. Prints "SUMMARY steps=N failed=M scenarios pass=P fail=F skip=S".
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const PERSIST = path.resolve(__dirname, '..');
const LOCAL = path.resolve(PERSIST, '..');
const LAUNCHER = path.join(LOCAL, 'tools', 'pg', 'pg-disposable.cjs');
const SCHEMA_TOOLS = path.join(LOCAL, 'tools', 'schema');
const MARKER = 'KM_PHASE2_DISPOSABLE_PG_RUN.json';
const KMSP = require('../../tools/pg/server-path.cjs');
const CMP = require('../../tools/schema/catalog_compare.cjs');

function namedEnv(name) { const v = process.env[name]; return typeof v === 'string' ? v : undefined; } // SystemRoot only

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!['--pg-bin', '--pg-root', '--port', '--log-dir', '--out-dir', '--timeout-ms'].includes(k) || i + 1 >= argv.length) throw new Error('ARG_INVALID ' + k);
    o[k.slice(2)] = argv[++i];
  }
  if (!o['pg-bin'] || !path.isAbsolute(o['pg-bin'])) throw new Error('ARG --pg-bin must be absolute');
  if (!o['pg-root'] || !path.isAbsolute(o['pg-root'])) throw new Error('ARG --pg-root must be absolute');
  if (!/pg-test/.test(o['pg-root'])) throw new Error('ARG --pg-root must be the pg-test root');
  const port = Number(o.port);
  if (!Number.isInteger(port) || !(port === 55432 || (port >= 55820 && port <= 55829))) throw new Error('ARG --port must be 55820..55829 (catalog_real slot) or 55432 (integrator)');
  o.port = port;
  o.timeout = o['timeout-ms'] ? Number(o['timeout-ms']) : 900000;
  if (!Number.isInteger(o.timeout) || o.timeout < 10000) throw new Error('ARG --timeout-ms invalid');
  return o;
}

let args;
try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error('REFUSE ' + e.message); process.exit(2); }

const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 17);
const logDir = args['log-dir'] ? path.resolve(args['log-dir']) : null;
if (logDir) fs.mkdirSync(logDir, { recursive: true });
const outDir = args['out-dir'] ? path.resolve(args['out-dir']) : null;
if (outDir) fs.mkdirSync(outDir, { recursive: true });
const logFile = logDir ? path.join(logDir, 'catalog_real.' + stamp + '.log') : null;
function log(s) { const line = '[' + new Date().toISOString() + '] ' + s; process.stdout.write(line + '\n'); if (logFile) fs.appendFileSync(logFile, line + '\n'); }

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
  const r = spawnSync(psqlPath, argv, { env: psqlEnv, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 300000, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  return { ok: r.status === 0 && !r.error, out: (r.stdout || '') + (r.stderr || ''), stdout: r.stdout || '' };
}
function qa(url, sql) { const r = spawnSync(psqlPath, ['-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', url, '-c', sql], { env: psqlEnv, encoding: 'utf8', windowsHide: true, timeout: 60000 }); return { ok: r.status === 0, out: ((r.stdout || '') + (r.stderr || '')).trim() }; }
function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }
function pidAlive(pid) {
  if (!pid) return false;
  const r = spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, env: childEnv });
  return new RegExp('"' + pid + '"').test(r.stdout || '');
}
function postmasterPid(dataDir) { try { return Number(fs.readFileSync(path.join(dataDir, 'postmaster.pid'), 'utf8').split(/\r?\n/)[0]); } catch (e) { return 0; } }

const state = { run: null, data: null, adminUrl: null, version: null, started: false, pids: new Set(), dbs: [], rootBefore: null };
function rootEntries() { try { return fs.readdirSync(args['pg-root']).sort(); } catch (e) { return ['(unreadable ' + e.code + ')']; } }
function startPg() {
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
  const ls = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true, env: childEnv });
  const listening = (ls.stdout || '').split(/\r?\n/).filter((l) => l.indexOf(':' + args.port + ' ') >= 0 && /LISTEN/i.test(l));
  step('CLEANUP port ' + args.port + ' not listening', listening.length === 0 ? 'PASS' : 'FAIL', listening.join(' | '));
  const after = rootEntries();
  const added = after.filter((x) => state.rootBefore.indexOf(x) < 0);
  const mine = added.filter((x) => state.run && path.basename(state.run) === x);
  step('CLEANUP pg-test root left as found (no entry of this run remains)', mine.length === 0 ? 'PASS' : 'FAIL', 'before [' + state.rootBefore.join(', ') + '] after [' + after.join(', ') + ']');
}

// ---- migration discovery: read the directories at run time ----------------------------------------------------------------
function listMigrations() {
  const MIG_RE = /^(\d{4})_[a-z0-9_]+\.up\.sql$/;
  const take = (dir, accept) => {
    const names = fs.readdirSync(dir); const out = [];
    for (const f of names) {
      const m = MIG_RE.exec(f); if (!m || !accept(Number(m[1]))) continue;
      const down = f.replace(/\.up\.sql$/, '.down.sql');
      if (!names.includes(down)) throw new Error('MIGRATION_PLAN_REFUSED missing down file for ' + f);
      out.push({ id: f.replace(/\.up\.sql$/, ''), up: path.join(dir, f) });
    }
    return out;
  };
  const c = take(path.join(LOCAL, 'db', 'migrations'), (n) => n >= 1 && n <= 8);
  const p = take(path.join(LOCAL, 'persist', 'migrations'), (n) => n >= 9);
  if (c.length !== 8) throw new Error('MIGRATION_PLAN_REFUSED expected db 0001..0008, found ' + c.length);
  const all = [...c, ...p].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (let i = 1; i < all.length; i++) if (all[i].id.slice(0, 4) === all[i - 1].id.slice(0, 4)) throw new Error('MIGRATION_PLAN_REFUSED duplicate number ' + all[i].id.slice(0, 4));
  return all;
}

function dumpCatalog(url) {
  const a = psql(url, [['-A', '-t'], ['-f', path.join(SCHEMA_TOOLS, 'catalog_query.sql')]]);
  const b = psql(url, [['-A', '-t'], ['-f', path.join(SCHEMA_TOOLS, 'catalog_indexes.sql')]]);
  const c = psql(url, [['-A', '-t'], ['-f', path.join(SCHEMA_TOOLS, 'catalog_objects.sql')]]);
  if (!a.ok || !b.ok || !c.ok) throw new Error('CATALOG_DUMP_FAILED ' + (!a.ok ? a.out : !b.ok ? b.out : c.out).slice(0, 400));
  return { catalog: JSON.parse(a.stdout), indexes: JSON.parse(b.stdout), objects: JSON.parse(c.stdout), rawCatalog: a.stdout, rawIndexes: b.stdout, rawObjects: c.stdout };
}
function runCompare(url, staticDir, applied) {
  const d = dumpCatalog(url);
  const res = CMP.compare({ staticDir, catalog: d.catalog, indexes: d.indexes, objects: d.objects, appliedFiles: applied });
  return { res, d };
}
const errLines = (out) => out.trim().split(String.fromCharCode(10)).filter((l) => /ERROR/.test(l)).join(' ').slice(0, 300);

async function main() {
  log('catalog_real.test ' + stamp + ' node ' + process.version + ' launcher sha256 ' + sha256File(LAUNCHER));
  for (const f of [path.join(SCHEMA_TOOLS, 'schema_coverage.cjs'), path.join(SCHEMA_TOOLS, 'catalog_query.sql'), path.join(SCHEMA_TOOLS, 'catalog_indexes.sql'), path.join(SCHEMA_TOOLS, 'catalog_compare.cjs'), __filename]) log('file ' + path.relative(LOCAL, f).replace(/\\/g, '/') + ' sha256 ' + sha256File(f));
  const migs = listMigrations();
  log('migrations found at run time (' + migs.length + '): ' + migs.map((m) => m.id).join(', '));
  step('migration list read from the directories (db 1..8 + persist >= 9; down twin present; no duplicate number)', migs.length >= 25 ? 'PASS' : 'FAIL', migs.length + ' files, last ' + migs[migs.length - 1].id);

  // 1. static parse
  const work = outDir || path.join(logDir || path.resolve(args['pg-root'], '..'), 'catalog_real_work_' + stamp);
  const staticDir = path.join(work, 'static'); fs.mkdirSync(staticDir, { recursive: true });
  const sc = spawnSync(process.execPath, [path.join(SCHEMA_TOOLS, 'schema_coverage.cjs'), '--phase2-local', LOCAL, '--out', staticDir], { encoding: 'utf8', env: childEnv, windowsHide: true });
  log('static: ' + (sc.stdout || '').trim() + (sc.stderr ? ' ' + sc.stderr.trim() : ''));
  const sm2 = /SUMMARY migrations=(\d+) source_columns=(\d+)[^\n]*?warnings=(\d+)/.exec(sc.stdout || '');
  step('STATIC schema_coverage over all migrations: exit 0, migrations == files found, 0 parser warnings', sc.status === 0 && sm2 && Number(sm2[1]) === migs.length && Number(sm2[3]) === 0 ? 'PASS' : 'FAIL', (sc.stdout || '').trim().slice(0, 300));
  if (sc.status !== 0 || !sm2) return;

  // 2. disposable PG
  startPg();
  const pre = psql(state.adminUrl, [['-A', '-t'], ['-c', "SELECT 'KMPRE' || chr(31) || version() || chr(31) || host(inet_server_addr()) || chr(31) || current_setting('listen_addresses') || chr(31) || encode(textsend(current_setting('data_directory')), 'hex')"]]);
  const m = pre.out.match(/KMPRE\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\n]*)\x1f([^\x1f\r\n]*)/);
  if (!pre.ok || !m || m[2] !== '127.0.0.1' || m[3] !== '127.0.0.1' || !KMSP.matchServerDataDir(KMSP.hexField(m[4]) || Buffer.alloc(0), state.data).ok) { step('PREFLIGHT loopback + pg-test data dir', 'FAIL', pre.out.trim()); return; }
  step('PREFLIGHT loopback + pg-test data dir', 'PASS', 'server "' + m[1].trim() + '" addr ' + m[2] + ' listen_addresses ' + m[3]);
  const dbName = 'km_disposable_catalog_' + stamp.slice(0, 14);
  const cd = psql(state.adminUrl, [['-c', 'CREATE DATABASE ' + dbName], ['-c', 'COMMENT ON DATABASE ' + dbName + " IS 'KM_DISPOSABLE_SYNTHETIC_ONLY'"]]);
  step('CREATE DATABASE ' + dbName, cd.ok ? 'PASS' : 'FAIL', cd.ok ? '' : cd.out.trim());
  if (!cd.ok) return;
  state.dbs.push(dbName);
  const u = new URL(state.adminUrl); u.pathname = '/' + dbName; const url = u.toString();

  // 3. apply ALL migrations
  let allUp = true;
  for (const x of migs) {
    const r = psql(url, [['-f', x.up], ['-c', "INSERT INTO audit.schema_migrations (migration_id, file_sha256) VALUES ('" + x.id + "', '" + sha256File(x.up) + "')"]], true);
    if (!r.ok) { step('UP ' + x.id, 'FAIL', errLines(r.out) || r.out.trim().slice(0, 600)); allUp = false; break; }
  }
  step('UP all ' + migs.length + ' migrations in order, each recorded in audit.schema_migrations', allUp ? 'PASS' : 'FAIL', allUp ? 'last ' + migs[migs.length - 1].id : '');
  if (!allUp) return;
  const rec = qa(url, 'SELECT count(*) FROM audit.schema_migrations');
  step('audit.schema_migrations rows == migrations applied', rec.out === String(migs.length) ? 'PASS' : 'FAIL', 'rows ' + rec.out + ' files ' + migs.length);

  // 4. dump + compare
  const applied = migs.map((x) => x.id);
  const { res, d } = runCompare(url, staticDir, applied);
  const catSha = crypto.createHash('sha256').update(d.rawCatalog).digest('hex');
  log('catalog dump sha256 ' + catSha + ' columns=' + d.catalog.columns.length + ' constraints=' + d.catalog.constraints.length + ' indexes=' + d.indexes.length);
  for (const c of res.checks) step('CHECK ' + c.name, c.ok ? 'PASS' : 'FAIL', c.detail);
  for (const x of res.unexplained.slice(0, 60)) step('UNEXPLAINED ' + x.cls + ' ' + x.object, 'FAIL', x.detail);
  step('real catalog == static model: 0 UNEXPLAINED differences (tables, columns, types, NOT NULL, PK, UNIQUE, FK, CHECK counts, unique indexes, RLS, policies)', res.unexplained.length === 0 ? 'PASS' : 'FAIL',
    'diffs ' + res.diffs.length + ' (explained ' + (res.diffs.length - res.unexplained.length) + ', unexplained ' + res.unexplained.length + '); columns static ' + res.stats.static_live_columns + ' catalog ' + res.stats.catalog_columns + ' matched ' + res.stats.columns_matched +
    '; types equal ' + res.stats.table_columns_type_equal + '/' + res.stats.table_columns_type_compared + '; PK ' + res.stats.catalog_constraints.PRIMARY_KEY + ' FK ' + res.stats.catalog_constraints.FOREIGN_KEY + ' UQ ' + res.stats.catalog_constraints.UNIQUE + ' CHECK ' + res.stats.catalog_constraints.CHECK +
    '; source columns ' + res.stats.source_columns + ' catalog-derived core ' + res.stats.catalog_derived.core + ' staging ' + res.stats.catalog_derived.staging + ' neither ' + res.stats.catalog_derived.neither);
  step('2,306 source columns re-derived from the REAL catalog: core + staging == 2306, neither == 0 (structure only; types / data / keys unverified)',
    res.stats.catalog_derived.core + res.stats.catalog_derived.staging === 2306 && res.stats.catalog_derived.neither === 0 ? 'PASS' : 'FAIL', JSON.stringify(res.stats.catalog_derived));
  if (outDir) {
    fs.writeFileSync(path.join(outDir, 'catalog.json'), d.rawCatalog);
    fs.writeFileSync(path.join(outDir, 'catalog-indexes.json'), d.rawIndexes);
    fs.writeFileSync(path.join(outDir, 'catalog-objects.json'), d.rawObjects);
    fs.writeFileSync(path.join(outDir, 'CATALOG-VS-STATIC.md'), CMP.renderMarkdown(res, { pg_version: state.version, applied: migs.length + ' (' + migs[0].id + ' .. ' + migs[migs.length - 1].id + ')' }));
    fs.writeFileSync(path.join(outDir, 'compare.json'), JSON.stringify({ stats: res.stats, checks: res.checks, diffs: res.diffs }, null, 2) + '\n');
  }

  // 5. negative controls (disposable DB only; each reverted, then the catalog must compare clean again)
  const baseOk = res.unexplained.length === 0;
  const neg = (name, mutate, revert, cls) => {
    const mu = mutate(); if (!mu.ok) { step('NEG ' + name, 'FAIL', 'mutation failed: ' + errLines(mu.out)); return; }
    let det;
    try { det = runCompare(url, staticDir, applied).res; } catch (e) { step('NEG ' + name, 'FAIL', 'compare threw ' + e.message); revert(); return; }
    const hit = det.unexplained.filter((x) => cls.includes(x.cls));
    const rv = revert();
    let back; try { back = runCompare(url, staticDir, applied).res; } catch (e) { back = { unexplained: [{ cls: 'threw', object: e.message }] }; }
    step('NEG ' + name + ': comparator reports an UNEXPLAINED ' + cls.join('/') + ', and is clean again after the revert', hit.length >= 1 && rv.ok && back.unexplained.length === 0 && baseOk ? 'PASS' : 'FAIL',
      'unexplained after mutation ' + det.unexplained.length + ' (' + [...new Set(det.unexplained.map((x) => x.cls))].join(',') + '); revert ok=' + rv.ok + '; unexplained after revert ' + back.unexplained.length);
  };
  neg('N1 extra column on core.warehouses', () => psql(url, [['-c', 'ALTER TABLE core.warehouses ADD COLUMN zz_catalog_probe text']]), () => psql(url, [['-c', 'ALTER TABLE core.warehouses DROP COLUMN zz_catalog_probe']]), ['column_catalog_only']);
  const fk = d.catalog.constraints.find((k) => k.type === 'f' && k.schema === 'ship');
  if (!fk) step('NEG N2 drop a foreign key', 'FAIL', 'no ship FK found in the catalog');
  else neg('N2 drop FK ' + fk.schema + '.' + fk.table + '.' + fk.name,
    () => psql(url, [['-c', 'ALTER TABLE ' + fk.schema + '.' + fk.table + ' DROP CONSTRAINT ' + fk.name]]),
    () => psql(url, [['-c', 'ALTER TABLE ' + fk.schema + '.' + fk.table + ' ADD CONSTRAINT ' + fk.name + ' ' + fk.def]]), ['constraint_static_only']);
  // N3: a text column of a ship table without dependent views, retype and back
  const cand = d.catalog.columns.filter((c) => c.schema === 'ship' && c.type === 'text' && c.nullable === 'YES').slice(0, 25);
  let n3 = false;
  for (const c of cand) {
    const tryM = psql(url, [['-c', 'ALTER TABLE ship.' + c.table + ' ALTER COLUMN ' + c.column + ' TYPE varchar(400)']]);
    if (!tryM.ok) continue;
    psql(url, [['-c', 'ALTER TABLE ship.' + c.table + ' ALTER COLUMN ' + c.column + ' TYPE text']]);
    neg('N3 retype ship.' + c.table + '.' + c.column + ' text -> varchar', () => psql(url, [['-c', 'ALTER TABLE ship.' + c.table + ' ALTER COLUMN ' + c.column + ' TYPE varchar(400)']]), () => psql(url, [['-c', 'ALTER TABLE ship.' + c.table + ' ALTER COLUMN ' + c.column + ' TYPE text']]), ['type_mismatch']);
    n3 = true; break;
  }
  if (!n3) step('NEG N3 retype a text column', 'FAIL', 'no retypable candidate among ' + cand.length);
  const core1 = d.catalog.columns.find((c) => c.schema === 'core' && c.table === 'warehouses' && c.column === 'is_active');
  if (!core1) step('NEG N4 rename a mapped core column', 'FAIL', 'core.warehouses.is_active not in the catalog');
  else neg('N4 rename mapped core.warehouses.is_active', () => psql(url, [['-c', 'ALTER TABLE core.warehouses RENAME COLUMN is_active TO zz_is_active_renamed']]), () => psql(url, [['-c', 'ALTER TABLE core.warehouses RENAME COLUMN zz_is_active_renamed TO is_active']]), ['source_class_mismatch', 'column_static_only']);
  neg('N6 extra function in schema core', () => psql(url, [['-c', 'CREATE FUNCTION core.zz_catalog_probe_fn() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$']]), () => psql(url, [['-c', 'DROP FUNCTION core.zz_catalog_probe_fn()']]), ['function_catalog_only']);
  neg('N7 extra user trigger on core.warehouses', () => psql(url, [['-c', 'CREATE FUNCTION core.zz_probe_trg() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$'], ['-c', 'CREATE TRIGGER zz_probe_trg BEFORE INSERT ON core.warehouses FOR EACH ROW EXECUTE FUNCTION core.zz_probe_trg()']]), () => psql(url, [['-c', 'DROP TRIGGER zz_probe_trg ON core.warehouses'], ['-c', 'DROP FUNCTION core.zz_probe_trg()']]), ['trigger_catalog_only']);
  neg('N5 enable row level security on core.warehouses', () => psql(url, [['-c', 'ALTER TABLE core.warehouses ENABLE ROW LEVEL SECURITY']]), () => psql(url, [['-c', 'ALTER TABLE core.warehouses DISABLE ROW LEVEL SECURITY']]), ['rls_mismatch']);
}

let finished = false;
async function finish(code) {
  if (finished) return; finished = true;
  try {
    if (state.started) for (const dn of state.dbs.slice()) {
      const dr = psql(state.adminUrl, [['-c', 'DROP DATABASE ' + dn + ' WITH (FORCE)']]);
      step('DROP DATABASE ' + dn, dr.ok ? 'PASS' : 'FAIL', dr.ok ? '' : dr.out.trim());
    }
  } catch (e) { step('DROP DATABASE', 'FAIL', String(e)); }
  try { stopPg(); } catch (e) { step('CLEANUP pg', 'FAIL', String(e)); }
  const bad = steps.filter((s) => s.status !== 'PASS');
  const scen = steps.filter((s) => s.name.startsWith('CHECK ') || s.name.startsWith('NEG ') || s.name.startsWith('real catalog') || s.name.startsWith('2,306'));
  const summary = { suite: 'catalog_real', stamp, pg_version: state.version, port: args.port, pg_root: args['pg-root'], run_dir: state.run, steps: steps.length, failed: bad.length,
    scenarios: { pass: scen.filter((s) => s.status === 'PASS').length, fail: scen.filter((s) => s.status === 'FAIL').length, skip: scen.filter((s) => s.status === 'SKIP').length },
    guarantee: 'local synthetic catalog (structure only): tables / columns / types / NOT NULL / PK / UNIQUE / FK / CHECK counts / unique indexes / RLS / policies vs the static parse; NOT Live data, NOT type or data acceptance', steps_detail: steps };
  if (logDir) fs.writeFileSync(path.join(logDir, 'catalog_real.' + stamp + '.summary.json'), JSON.stringify(summary, null, 2) + '\n');
  log('SUMMARY steps=' + steps.length + ' failed=' + bad.length + ' scenarios pass=' + summary.scenarios.pass + ' fail=' + summary.scenarios.fail + ' skip=' + summary.scenarios.skip + (code ? ' (forced exit ' + code + ')' : ''));
  process.exit(code || (bad.length ? 1 : 0));
}

const timer = setTimeout(() => { step('OVERALL TIMEOUT ' + args.timeout + ' ms', 'FAIL', 'hung promise or stuck step'); finish(1); }, args.timeout);
main().then(() => { clearTimeout(timer); return finish(0); }, (e) => { clearTimeout(timer); step('MAIN', 'FAIL', String(e && e.stack || e)); return finish(1); });
