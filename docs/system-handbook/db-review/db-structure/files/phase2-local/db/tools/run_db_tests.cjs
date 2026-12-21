#!/usr/bin/env node
'use strict';
/*
 * run_db_tests.cjs - run the KM Phase 2 DB candidate against an EXPLICIT, DISPOSABLE, LOOPBACK PostgreSQL.
 *
 * Refuses (exit 2, nothing executed) unless ALL hold:
 *   --db-url postgresql://<user>@127.0.0.1|[::1]:<port>/<db>   (IP literal only; no "localhost", no query string, no host list)
 *   --i-understand-disposable                                 (explicit flag)
 *   --psql <absolute path to psql(.exe)>                       (no PATH lookup)
 *   --expect-data-dir-contains <marker>                        (server data_directory must contain it, e.g. pg-test)
 *   --log-dir <dir>
 * It never reads environment variables or config files to find a database. psql is started with an empty
 * environment except PGCLIENTENCODING=UTF8, PGPASSFILE/PGSERVICEFILE/PGSYSCONFDIR pointing to a non-existent path
 * (so no hidden credentials / services are used) and the Windows SystemRoot variable (needed by the runtime).
 * Preflight (read-only on the given DB): inet_server_addr() loopback, listen_addresses loopback-only, data_directory
 * contains the marker. Then it CREATEs its own database km_disposable_c_<stamp>, COMMENTs it
 * KM_DISPOSABLE_SYNTHETIC_ONLY, runs everything there and DROPs it at the end. The given database is never written.
 *
 * Sequence: up 0001..N -> fixtures -> t01..t07 (one psql session each, after t00 helpers) -> down N..0001 ->
 * t90 (empty) -> rebuild: up 0001..N -> t01 -> down N..0001 -> t90 -> drop database.
 *
 *   node run_db_tests.cjs --self-test
 *   node run_db_tests.cjs --db-url postgresql://km_test@127.0.0.1:55440/postgres --i-understand-disposable \
 *        --psql C:/.../bin/psql.exe --expect-data-dir-contains pg-test --log-dir <dir>
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const DB_DIR = path.resolve(__dirname, '..');
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]']);

function parseArgs(argv) {
  const out = { flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--i-understand-disposable' || a === '--self-test') { out.flags.add(a); continue; }
    if (['--db-url', '--psql', '--log-dir', '--expect-data-dir-contains'].includes(a)) {
      if (i + 1 >= argv.length) throw new Error('ARG_MISSING_VALUE ' + a);
      out[a.slice(2)] = argv[++i];
      continue;
    }
    throw new Error('ARG_UNKNOWN ' + a);
  }
  return out;
}

// Returns { ok:true, url } or { ok:false, code }.
function guard(args) {
  if (!args.flags.has('--i-understand-disposable')) return { ok: false, code: 'REFUSE_NO_DISPOSABLE_FLAG' };
  if (!args['db-url']) return { ok: false, code: 'REFUSE_NO_DB_URL' };
  let u;
  try { u = new URL(args['db-url']); } catch (e) { return { ok: false, code: 'REFUSE_URL_UNPARSEABLE' }; }
  if (u.protocol !== 'postgresql:' && u.protocol !== 'postgres:') return { ok: false, code: 'REFUSE_URL_SCHEME' };
  if (!LOOPBACK_HOSTS.has(u.hostname)) return { ok: false, code: 'REFUSE_NON_LOOPBACK_HOST' };
  if (u.search || u.hash) return { ok: false, code: 'REFUSE_URL_PARAMETERS' };
  if (args['db-url'].split('@').length > 2 || /,/.test(u.host)) return { ok: false, code: 'REFUSE_URL_MULTI_HOST' };
  if (!/^\d{2,5}$/.test(u.port)) return { ok: false, code: 'REFUSE_PORT_NOT_EXPLICIT' };
  const db = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(db)) return { ok: false, code: 'REFUSE_DB_NAME' };
  if (!args.psql || !path.isAbsolute(args.psql)) return { ok: false, code: 'REFUSE_PSQL_NOT_ABSOLUTE' };
  if (!/^psql(\.exe)?$/i.test(path.basename(args.psql))) return { ok: false, code: 'REFUSE_PSQL_NAME' };
  if (!args['expect-data-dir-contains'] || args['expect-data-dir-contains'].length < 4) return { ok: false, code: 'REFUSE_NO_DATA_DIR_MARKER' };
  if (!args['log-dir']) return { ok: false, code: 'REFUSE_NO_LOG_DIR' };
  return { ok: true, url: u };
}

function selfTest() {
  const base = ['--i-understand-disposable', '--psql', path.resolve('/x/bin/psql.exe'), '--expect-data-dir-contains', 'pg-test', '--log-dir', '/tmp/x'];
  const cases = [
    ['loopback ipv4 accepted', ['--db-url', 'postgresql://km_test@127.0.0.1:55440/postgres', ...base], true],
    ['loopback ipv6 accepted', ['--db-url', 'postgresql://km_test@[::1]:55440/postgres', ...base], true],
    ['missing flag refused', ['--db-url', 'postgresql://km_test@127.0.0.1:55440/postgres', '--psql', path.resolve('/x/bin/psql.exe'), '--expect-data-dir-contains', 'pg-test', '--log-dir', '/tmp/x'], 'REFUSE_NO_DISPOSABLE_FLAG'],
    ['missing url refused', [...base], 'REFUSE_NO_DB_URL'],
    ['localhost refused (name, not literal)', ['--db-url', 'postgresql://km_test@localhost:55440/postgres', ...base], 'REFUSE_NON_LOOPBACK_HOST'],
    ['remote host refused', ['--db-url', 'postgresql://km_test@db.example.com:5432/postgres', ...base], 'REFUSE_NON_LOOPBACK_HOST'],
    ['private LAN refused', ['--db-url', 'postgresql://km_test@192.168.1.5:5432/postgres', ...base], 'REFUSE_NON_LOOPBACK_HOST'],
    ['127.0.0.2 refused (only 127.0.0.1)', ['--db-url', 'postgresql://km_test@127.0.0.2:5432/postgres', ...base], 'REFUSE_NON_LOOPBACK_HOST'],
    ['host override via query refused', ['--db-url', 'postgresql://km_test@127.0.0.1:55440/postgres?host=db.example.com', ...base], 'REFUSE_URL_PARAMETERS'],
    ['service param refused', ['--db-url', 'postgresql://km_test@127.0.0.1:55440/postgres?service=prod', ...base], 'REFUSE_URL_PARAMETERS'],
    ['multi-host refused', ['--db-url', 'postgresql://km_test@127.0.0.1:55440,db.example.com:5432/postgres', ...base], 'REFUSE_URL_UNPARSEABLE_OR_MULTI'],
    ['missing port refused', ['--db-url', 'postgresql://km_test@127.0.0.1/postgres', ...base], 'REFUSE_PORT_NOT_EXPLICIT'],
    ['other scheme refused', ['--db-url', 'mysql://km_test@127.0.0.1:3306/postgres', ...base], 'REFUSE_URL_SCHEME'],
    ['relative psql refused', ['--db-url', 'postgresql://km_test@127.0.0.1:55440/postgres', '--i-understand-disposable', '--psql', 'psql', '--expect-data-dir-contains', 'pg-test', '--log-dir', '/tmp/x'], 'REFUSE_PSQL_NOT_ABSOLUTE'],
    ['non-psql binary refused', ['--db-url', 'postgresql://km_test@127.0.0.1:55440/postgres', '--i-understand-disposable', '--psql', path.resolve('/x/bin/sh.exe'), '--expect-data-dir-contains', 'pg-test', '--log-dir', '/tmp/x'], 'REFUSE_PSQL_NAME'],
    ['no data-dir marker refused', ['--db-url', 'postgresql://km_test@127.0.0.1:55440/postgres', '--i-understand-disposable', '--psql', path.resolve('/x/bin/psql.exe'), '--log-dir', '/tmp/x'], 'REFUSE_NO_DATA_DIR_MARKER'],
  ];
  let fail = 0;
  for (const [name, argv, expect] of cases) {
    let r;
    try { r = guard(parseArgs(argv)); } catch (e) { r = { ok: false, code: 'ARG_ERROR' }; }
    let pass;
    if (expect === true) pass = r.ok === true;
    else if (expect === 'REFUSE_URL_UNPARSEABLE_OR_MULTI') pass = r.ok === false && /REFUSE_URL_(UNPARSEABLE|MULTI_HOST)|REFUSE_NON_LOOPBACK_HOST|REFUSE_PORT_NOT_EXPLICIT/.test(r.code);
    else pass = r.ok === false && r.code === expect;
    if (!pass) fail++;
    console.log((pass ? 'PASS' : 'FAIL') + '  guard: ' + name + '  -> ' + (r.ok ? 'ACCEPT' : r.code));
  }
  console.log('self-test (argument guard only, no database): ' + (cases.length - fail) + '/' + cases.length + ' PASS');
  return fail === 0 ? 0 : 1;
}

function namedEnv(name) {
  // Only explicitly named variables are read (SystemRoot is required by Windows binaries).
  const v = process.env[name];
  return typeof v === 'string' ? v : undefined;
}

function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error('REFUSE ' + e.message); return 2; }
  if (args.flags.has('--self-test')) return selfTest();
  const g = guard(args);
  if (!g.ok) { console.error('REFUSE ' + g.code + ' (nothing executed)'); return 2; }
  if (!fs.existsSync(args.psql)) { console.error('REFUSE PSQL_NOT_FOUND'); return 2; }
  const logDir = path.resolve(args['log-dir']);
  fs.mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const logFile = path.join(logDir, 'run_db_tests.' + stamp + '.log');
  const log = (s) => { fs.appendFileSync(logFile, s + '\n'); process.stdout.write(s + '\n'); };
  const nowhere = path.join(logDir, '__no_such_pg_file__');
  const env = { PGCLIENTENCODING: 'UTF8', PGPASSFILE: nowhere, PGSERVICEFILE: nowhere, PGSYSCONFDIR: nowhere };
  const sr = namedEnv('SystemRoot'); if (sr) env.SystemRoot = sr;

  const adminUrl = g.url.toString();
  const dbName = 'km_disposable_c_' + stamp;
  const testUrl = new URL(adminUrl); testUrl.pathname = '/' + dbName;

  function psql(label, url, parts, single) {
    const argv = ['-X', '-w', '-v', 'ON_ERROR_STOP=1', '-d', url];
    if (single) argv.push('-1');
    for (const p of parts) argv.push(p[0], p[1]);
    const r = spawnSync(args.psql, argv, { env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
    const out = (r.stdout || '') + (r.stderr || '');
    fs.appendFileSync(logFile, '\n===== ' + label + ' (exit ' + r.status + (r.error ? ' error ' + r.error.code : '') + ')\n' + out + '\n');
    const passes = (out.match(/PASS: /g) || []).length;
    const failLine = (out.match(/TEST FAIL: [^\n]*/) || out.match(/ERROR: [^\n]*/) || [''])[0];
    return { ok: r.status === 0 && !r.error, passes, failLine, out };
  }

  const results = [];
  function step(label, url, parts, single) {
    const r = psql(label, url, parts, single);
    results.push({ step: label, result: r.ok ? 'PASS' : 'FAIL', asserts_passed: r.passes, failure: r.ok ? '' : r.failLine });
    log((r.ok ? 'PASS' : 'FAIL') + '  ' + label + (r.passes ? '  (' + r.passes + ' assertions)' : '') + (r.ok ? '' : '  ' + r.failLine));
    return r;
  }

  log('run_db_tests ' + stamp + ' admin=' + adminUrl.replace(/:[^:@/]*@/, ':***@') + ' testdb=' + dbName);
  const pre = step('PREFLIGHT', adminUrl, [['-c', "SELECT 'KMPRE|' || version() || '|' || coalesce(host(inet_server_addr()), 'socket') || '|' || current_setting('listen_addresses') || '|' || current_setting('data_directory') || '|' || current_setting('port') AS kmpre"]]);
  const m = pre.out.match(/KMPRE\|([^\n|]*)\|([^\n|]*)\|([^\n|]*)\|([^\n|]*)\|([^\n|]*)/);
  if (!pre.ok || !m) { log('REFUSE PREFLIGHT_FAILED'); return 2; }
  const [, version, addr, listen, dataDir, port] = m;
  log('server: ' + version.trim() + ' | addr ' + addr + ' | listen_addresses ' + listen + ' | port ' + port + ' | data_directory marker ' + (dataDir.includes(args['expect-data-dir-contains']) ? 'present' : 'ABSENT'));
  if (!['127.0.0.1', '::1'].includes(addr)) { log('REFUSE SERVER_ADDR_NOT_LOOPBACK'); return 2; }
  if (!listen.split(',').map((s) => s.trim()).every((s) => ['127.0.0.1', '::1'].includes(s))) { log('REFUSE LISTEN_NOT_LOOPBACK_ONLY'); return 2; }
  if (!dataDir.includes(args['expect-data-dir-contains'])) { log('REFUSE DATA_DIR_MARKER_ABSENT'); return 2; }

  const migDir = path.join(DB_DIR, 'migrations');
  const ups = fs.readdirSync(migDir).filter((f) => /^\d{4}_[a-z0-9_]+\.up\.sql$/.test(f)).sort();
  const t = (f) => path.join(DB_DIR, 'tests', f);
  const helpers = ['-f', t('t00_helpers.sql')];
  const tests = fs.readdirSync(path.join(DB_DIR, 'tests')).filter((f) => /^t0[1-9]_.*\.sql$/.test(f)).sort();

  step('CREATE_DATABASE ' + dbName, adminUrl, [['-c', 'CREATE DATABASE ' + dbName], ['-c', 'COMMENT ON DATABASE ' + dbName + " IS 'KM_DISPOSABLE_SYNTHETIC_ONLY'"]]);
  const url = testUrl.toString();
  function upAll(tag) {
    for (const f of ups) {
      const id = f.replace('.up.sql', '');
      const r = step(tag + ' UP ' + id, url, [['-f', path.join(migDir, f)], ['-c', "INSERT INTO audit.schema_migrations (migration_id, file_sha256) VALUES ('" + id + "', '" + sha256File(path.join(migDir, f)) + "')"]], true);
      if (!r.ok) return false;
    }
    return true;
  }
  function downAll(tag) {
    for (const f of ups.slice().reverse()) {
      const id = f.replace('.up.sql', '');
      const r = step(tag + ' DOWN ' + id, url, [['-c', "DELETE FROM audit.schema_migrations WHERE migration_id = '" + id + "'"], ['-f', path.join(migDir, id + '.down.sql')]], true);
      if (!r.ok) return false;
    }
    return true;
  }
  let ok = upAll('BUILD');
  if (ok) {
    step('FIXTURES fixtures/0001_syn_seed.sql', url, [['-f', path.join(DB_DIR, 'fixtures', '0001_syn_seed.sql')]], true);
    for (const f of tests) step('TEST ' + f, url, [helpers, ['-f', t(f)]]);
  }
  if (downAll('BUILD')) step('TEST t90_after_full_down.sql (after BUILD down)', url, [helpers, ['-f', t('t90_after_full_down.sql')]]);
  if (upAll('REBUILD')) step('TEST t01_structure.sql (after REBUILD)', url, [helpers, ['-f', t('t01_structure.sql')]]);
  if (downAll('REBUILD')) step('TEST t90_after_full_down.sql (after REBUILD down)', url, [helpers, ['-f', t('t90_after_full_down.sql')]]);
  step('DROP_DATABASE ' + dbName, adminUrl, [['-c', 'DROP DATABASE ' + dbName]]);

  const failed = results.filter((r) => r.result !== 'PASS');
  const summary = { stamp, server_version: version.trim(), port, listen_addresses: listen, test_database: dbName,
    steps: results.length, failed: failed.length, assertions_passed: results.reduce((a, r) => a + r.asserts_passed, 0), results };
  fs.writeFileSync(path.join(logDir, 'run_db_tests.' + stamp + '.summary.json'), JSON.stringify(summary, null, 2) + '\n');
  log('SUMMARY steps=' + results.length + ' failed=' + failed.length + ' assertions_passed=' + summary.assertions_passed + ' log=' + path.basename(logFile));
  return failed.length ? 1 : 0;
}

process.exitCode = main();
