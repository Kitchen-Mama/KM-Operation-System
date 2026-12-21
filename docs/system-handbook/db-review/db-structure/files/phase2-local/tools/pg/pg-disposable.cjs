'use strict';
// Disposable local PostgreSQL for phase2-local tests (Owner-approved 2026-12-18; hardened by agent B, P2-PG-SAFETY).
// Rules: binaries from an explicit absolute --bin dir; a NEW run dir created by this tool directly inside the fixed
// root <...>/km-phase2-tools/pg-test; listen 127.0.0.1 only; pg_hba allows 127.0.0.1/32 only; no Windows service
// (never `pg_ctl register`); synthetic data only.
//
// Guarantees (tested by tools/pg/tests/pg_disposable.test.cjs with injected fs / spawn / probes):
// - root: raw argument absolute, no UNC / '.' / '..', not a drive root, named pg-test inside km-phase2-tools, an
//   existing directory that is not a link and whose realpath equals the argument (case-insensitive on win32);
// - run dir: only `run-<utc stamp>-p<port>-<16 hex nonce>` directly inside that root, created by this tool with a
//   non-recursive mkdir, never a link, canonical, never the root itself;
// - marker: written with flag wx by this tool; stop verifies tool / version / synthetic / no service / 127.0.0.1 /
//   port / root / run name / nonce / data. The data dir is RECOMPUTED as <run>/data, the marker value is only compared;
// - stop: postmaster.pid must name this data dir and port; pg_ctl must exit 0, the postmaster PID must be gone, the
//   port must not accept connections and postmaster.pid must be gone - otherwise FAIL and the run dir is KEPT;
// - stop (round f, agent P, P0): the data line of postmaster.pid is compared as BYTES decoded two ways only - strict
//   UTF-8, then the Windows ANSI code page (ACP, read from HKLM ...\Nls\CodePage ACP) with a fatal TextDecoder - and the
//   decoded path must still equal <run>/data exactly after canonicalisation (samePath). PostgreSQL on Windows writes
//   DataDir in the ACP (CP950 / Big5 on this zh-TW machine), so a UTF-8-only read garbled every non-ASCII path and the
//   guard refused (PIDFILE_DATA_MISMATCH) while the postmaster kept running. ACP unknown / not decodable / different
//   path => still PIDFILE_DATA_MISMATCH. Before pg_ctl is called the PID's OS identity is checked: the process must
//   exist, its executable must be <bin>/postgres(.exe) and its command line must name exactly one `-D <run>/data`
//   (no data_directory override). Query unavailable / process absent / any mismatch => REFUSED, nothing stopped,
//   run dir kept;
// - delete: every run / root / marker / data check is repeated right before the delete, the tree is lstat-walked and
//   refused if it contains any link, and only that exact run dir is removed.
// Not guaranteed: a marker forged with internally consistent values in a correctly named dir inside the root is
// accepted (there is no secret); a reparse point lstat does not report as a link is caught only via realpath.
//
// Usage:
//   node pg-disposable.cjs start --bin <abs pgsql/bin> --root <abs .../km-phase2-tools/pg-test> --port <n>
//   node pg-disposable.cjs stop  --bin <abs pgsql/bin> --run <run dir printed by start> [--root <root>] [--port <n>] [--keep]
// Exit: 0 ok, 1 FAIL (run dir kept), 2 REFUSED (nothing stopped or deleted by the refused step).
const fsReal = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { GuardError, makeGuard } = require('./path-guard.cjs');
const { ACP_LABELS, defaultSystemCodePage, matchPathBytes } = require('./server-path.cjs');

const MARKER = 'KM_PHASE2_DISPOSABLE_PG_RUN.json';
const TOOL_ID = 'pg-disposable';
const TOOL_VERSION = 2;
const ROOT_NAME = 'pg-test';
const ROOT_PARENT_NAME = 'km-phase2-tools';
const RUN_RE = /^run-(\d{8}T\d{9}Z)-p(\d{5})-([0-9a-f]{16})$/;
const PORT_MIN = 49152, PORT_MAX = 65535;
const MARKER_MAX_BYTES = 8192;

class FailError extends Error { constructor(code, detail, extra) { super(code + (detail ? ' ' + detail : '')); this.code = code; this.detail = detail || ''; this.extra = extra || {}; } }

function defaultDeps() {
  return {
    fs: fsReal,
    platform: process.platform,
    spawnSync,
    now: () => new Date(),
    randomHex: (bytes) => crypto.randomBytes(bytes).toString('hex'),
    portFree: (port) => new Promise((res) => {
      const s = net.createServer(); s.once('error', () => res(false));
      s.listen(port, '127.0.0.1', () => s.close(() => res(true)));
    }),
    // true = something accepts connections (or the probe could not decide: treated as listening)
    portListening: (port) => new Promise((res) => {
      const c = net.connect({ host: '127.0.0.1', port });
      const done = (v) => { c.removeAllListeners(); c.destroy(); res(v); };
      c.setTimeout(2000, () => done(true));
      c.once('connect', () => done(true));
      c.once('error', (e) => done(!(e && e.code === 'ECONNREFUSED')));
    }),
    // signal 0 only tests existence; EPERM means it exists
    pidAlive: (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); } },
    systemCodePage: defaultSystemCodePage,
    processInfo: defaultProcessInfo,
    log: (line) => console.log(line)
  };
}

// ------------------------------------------------------------------ pidfile encoding + OS process identity (round f, P0)
// round g (lane A1): ACP_LABELS / defaultSystemCodePage / the byte-path decoder moved to ./server-path.cjs so that suites
// comparing current_setting('data_directory') use the SAME rules; behaviour and exports are unchanged.

/**
 * Read-only OS query of one PID. Returns { status: 'FOUND', pid, name, exe, cmdline | argv } | { status: 'NOT_FOUND' }
 * | { status: 'UNAVAILABLE', detail }. win32: PowerShell Get-CimInstance Win32_Process; the JSON is returned as base64
 * of its UTF-8 bytes so a non-ASCII command line survives any console code page. linux: /proc/<pid>/{exe,cmdline}.
 */
function defaultProcessInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return { status: 'UNAVAILABLE', detail: 'bad pid ' + pid };
  if (process.platform === 'win32') {
    const ps = "$ErrorActionPreference = 'Stop'; $p = @(Get-CimInstance -ClassName Win32_Process -Filter 'ProcessId=" + pid + "'); " +
      "$o = if ($p.Count -eq 0) { [ordered]@{ found = $false } } else { [ordered]@{ found = $true; count = $p.Count; pid = $p[0].ProcessId; name = $p[0].Name; exe = $p[0].ExecutablePath; cmdline = $p[0].CommandLine } }; " +
      "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($o | ConvertTo-Json -Compress)))";
    let r;
    try { r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 60000 }); } catch (e) { return { status: 'UNAVAILABLE', detail: 'spawn ' + String(e && e.code) }; }
    if (r.error || r.status !== 0) return { status: 'UNAVAILABLE', detail: 'powershell exit ' + r.status + ' ' + String(r.error || '') + ' ' + String(r.stderr || '').trim().slice(0, 300) };
    let o;
    try { o = JSON.parse(Buffer.from(String(r.stdout).trim(), 'base64').toString('utf8')); } catch (e) { return { status: 'UNAVAILABLE', detail: 'unparseable process query output' }; }
    if (!o || o.found !== true) return { status: 'NOT_FOUND' };
    if (o.count !== 1 || o.pid !== pid) return { status: 'UNAVAILABLE', detail: 'process query answered count=' + o.count + ' pid=' + o.pid };
    return { status: 'FOUND', pid: o.pid, name: o.name, exe: o.exe || null, cmdline: typeof o.cmdline === 'string' ? o.cmdline : null };
  }
  if (process.platform === 'linux') {
    try {
      const exe = fsReal.readlinkSync('/proc/' + pid + '/exe');
      const argv = fsReal.readFileSync('/proc/' + pid + '/cmdline').toString('utf8').split(String.fromCharCode(0)).filter((x, i, a) => !(x === '' && i === a.length - 1));
      return { status: 'FOUND', pid, name: path.basename(exe), exe, argv };
    } catch (e) { return e && e.code === 'ENOENT' ? { status: 'NOT_FOUND' } : { status: 'UNAVAILABLE', detail: String(e && e.code) }; }
  }
  return { status: 'UNAVAILABLE', detail: 'no process query on ' + process.platform };
}

/** Windows command line -> argv (CommandLineToArgvW rules: program name to the next quote / blank; then 2n / 2n+1 backslash rules, "" inside quotes = "). */
function splitWinCmdline(s) {
  const out = []; let i = 0; const n = s.length;
  const blank = (c) => c === ' ' || c === '\t';
  while (i < n && blank(s[i])) i++;
  if (i >= n) return out;
  let prog = '';
  if (s[i] === '"') { i++; while (i < n && s[i] !== '"') prog += s[i++]; i++; } else { while (i < n && !blank(s[i])) prog += s[i++]; }
  out.push(prog);
  for (;;) {
    while (i < n && blank(s[i])) i++;
    if (i >= n) break;
    let a = ''; let q = false;
    while (i < n && (q || !blank(s[i]))) {
      if (s[i] === '\\') {
        let k = 0; while (i < n && s[i] === '\\') { k++; i++; }
        if (s[i] === '"') { a += '\\'.repeat(k >> 1); if (k % 2) { a += '"'; i++; } } else a += '\\'.repeat(k);
      } else if (s[i] === '"') {
        if (q && s[i + 1] === '"') { a += '"'; i += 2; } else { q = !q; i++; }
      } else a += s[i++];
    }
    out.push(a);
  }
  return out;
}

/** postmaster.pid as bytes: line 1 pid, line 2 DataDir (raw bytes), line 4 port. */
function splitPidfileBytes(buf) {
  const lines = []; let s = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 0x0a) { lines.push(buf.subarray(s, i > s && buf[i - 1] === 0x0d ? i - 1 : i)); s = i + 1; }
  if (s < buf.length) lines.push(buf.subarray(s));
  return lines;
}

function createLauncher(depsIn) {
  const d = Object.assign(defaultDeps(), depsIn || {});
  const fs = d.fs;
  const G = makeGuard(fs, d.platform);
  const P = G.P;
  const EXE = G.win ? '.exe' : '';

  function checkPort(raw) {
    const port = Number(raw);
    if (!Number.isInteger(port) || port < PORT_MIN || port > PORT_MAX) throw new GuardError('PORT_RANGE', String(raw));
    return port;
  }
  function checkBin(raw, exes) {
    if (typeof raw !== 'string' || !P.isAbsolute(raw)) throw new GuardError('BIN_NOT_ABSOLUTE', String(raw));
    for (const e of exes) {
      const st = G.lstatOrNull(P.join(raw, e + EXE));
      if (!st) throw new GuardError('BIN_MISSING_EXE', e + EXE);
      if (st.isSymbolicLink()) throw new GuardError('BIN_EXE_IS_LINK', e + EXE);
      if (!st.isFile()) throw new GuardError('BIN_EXE_NOT_FILE', e + EXE);
    }
    return P.resolve(raw);
  }
  /** Shape + canonical checks of the fixed root. allowCreateLeaf: start may create the pg-test leaf (non-recursive). */
  function checkRoot(raw, allowCreateLeaf) {
    const root = G.rawPathOk(raw, 'ROOT');
    if (G.isDriveRoot(root)) throw new GuardError('ROOT_IS_DRIVE_ROOT', root);
    if (P.basename(root).toLowerCase() !== ROOT_NAME) throw new GuardError('ROOT_NAME', root);
    const parent = P.dirname(root);
    if (P.basename(parent).toLowerCase() !== ROOT_PARENT_NAME) throw new GuardError('ROOT_PARENT_NAME', root);
    if (G.isDriveRoot(parent)) throw new GuardError('ROOT_PARENT_IS_DRIVE_ROOT', root);
    if (allowCreateLeaf && !G.lstatOrNull(root)) {
      G.canonicalDir(parent, 'ROOT_PARENT');
      fs.mkdirSync(root); // non-recursive: the parent must already exist and be canonical
    }
    G.canonicalDir(root, 'ROOT');
    return root;
  }
  /** run dir: absolute, directly inside root, tool-shaped name, canonical, not a link. */
  function checkRun(rawRun, root) {
    const run = G.rawPathOk(rawRun, 'RUN');
    if (G.isDriveRoot(run)) throw new GuardError('RUN_IS_DRIVE_ROOT', run);
    if (G.samePath(run, root)) throw new GuardError('RUN_IS_ROOT', run);
    if (!G.samePath(P.dirname(run), root)) throw new GuardError('RUN_OUTSIDE_ROOT', run);
    const m = RUN_RE.exec(P.basename(run));
    if (!m) throw new GuardError('RUN_NAME', P.basename(run));
    G.canonicalDir(run, 'RUN');
    return { run, name: P.basename(run), port: Number(m[2]), nonce: m[3] };
  }
  function readMarker(run) {
    const mp = P.join(run, MARKER);
    const st = G.plainFile(mp, 'MARKER');
    if (st.size > BigInt(MARKER_MAX_BYTES)) throw new GuardError('MARKER_TOO_LARGE', mp);
    let meta;
    try { meta = JSON.parse(fs.readFileSync(mp, 'utf8')); } catch (e) { throw new GuardError('MARKER_UNPARSEABLE', mp); }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new GuardError('MARKER_UNPARSEABLE', mp);
    return meta;
  }
  /** Every marker field is compared against values recomputed from the run dir; meta.data is never used as a path. */
  function checkMarker(meta, r, root, expectPort) {
    if (meta.tool !== TOOL_ID) throw new GuardError('MARKER_TOOL', String(meta.tool));
    if (meta.tool_version !== TOOL_VERSION) throw new GuardError('MARKER_VERSION', String(meta.tool_version));
    if (meta.synthetic_only !== true) throw new GuardError('MARKER_NOT_SYNTHETIC');
    if (meta.windows_service !== false) throw new GuardError('MARKER_SERVICE');
    if (meta.host !== '127.0.0.1') throw new GuardError('MARKER_HOST', String(meta.host));
    if (!Number.isInteger(meta.port) || meta.port !== r.port) throw new GuardError('MARKER_PORT', String(meta.port));
    if (expectPort !== undefined && meta.port !== expectPort) throw new GuardError('PORT_MISMATCH', meta.port + ' != ' + expectPort);
    if (meta.run_name !== r.name) throw new GuardError('MARKER_RUN_NAME', String(meta.run_name));
    if (meta.nonce !== r.nonce) throw new GuardError('MARKER_NONCE');
    if (typeof meta.root !== 'string' || !G.samePath(meta.root, root)) throw new GuardError('MARKER_ROOT', String(meta.root));
    const data = P.join(r.run, 'data');
    if (meta.data_name !== 'data' || typeof meta.data !== 'string' || !G.samePath(meta.data, data)) throw new GuardError('MARKER_DATA', String(meta.data));
    if (meta.postmaster_pid !== undefined && !(Number.isInteger(meta.postmaster_pid) && meta.postmaster_pid > 0)) throw new GuardError('MARKER_PID', String(meta.postmaster_pid));
    return data;
  }
  function readPidfile(data) {
    const pf = P.join(data, 'postmaster.pid');
    const st = G.lstatOrNull(pf);
    if (!st) return null;
    if (st.isSymbolicLink() || !st.isFile()) throw new GuardError('PIDFILE_NOT_FILE', pf);
    const lines = splitPidfileBytes(fs.readFileSync(pf)); // bytes: the data line is NOT assumed to be UTF-8
    const ascii = (b) => (b ? b.toString('latin1').trim() : '');
    return { pid: Number(ascii(lines[0])), dataBytes: lines[1] || Buffer.alloc(0), port: Number(ascii(lines[3])) };
  }
  /**
   * The pidfile data line must name `data` exactly. Tried in this order, each with a FATAL decoder (invalid bytes never
   * become U+FFFD): strict UTF-8, then the system ACP. A decoding is accepted only if the decoded path equals `data`
   * after canonicalisation (G.samePath). Anything else refuses with PIDFILE_DATA_MISMATCH (detail: attempts + hex).
   */
  function matchPidfileData(bytes, data) {
    const r = matchPathBytes(bytes, data, { samePath: G.samePath, isAbsolute: (p) => P.isAbsolute(p), systemCodePage: d.systemCodePage });
    if (r.ok) return { encoding: r.encoding, tries: r.tries };
    throw new GuardError('PIDFILE_DATA_MISMATCH', r.tries.join(' | ') + ' | hex ' + bytes.toString('hex').slice(0, 1200));
  }
  /**
   * The PID about to be signalled must be OUR postmaster: OS process exists, executable == <bin>/postgres(.exe), command
   * line names exactly one -D equal to `data` and no data_directory override. Read-only query; refusal on anything else.
   */
  function verifyProcess(pid, bin, data) {
    let info;
    try { info = d.processInfo(pid); } catch (e) { info = { status: 'UNAVAILABLE', detail: String(e && e.message) }; }
    if (!info || info.status === 'UNAVAILABLE' || (info.status !== 'FOUND' && info.status !== 'NOT_FOUND')) throw new GuardError('PROC_QUERY_UNAVAILABLE', 'pid ' + pid + ' ' + String(info && info.detail || ''));
    if (info.status === 'NOT_FOUND') throw new GuardError('PROC_NOT_FOUND', 'pid ' + pid + ' from postmaster.pid is not a running process (stale pidfile?)');
    const wantExe = P.join(bin, 'postgres' + EXE);
    if (typeof info.exe !== 'string' || !info.exe) throw new GuardError('PROC_EXE_UNKNOWN', 'pid ' + pid);
    if (!P.isAbsolute(info.exe) || !G.samePath(info.exe, wantExe)) throw new GuardError('PROC_EXE_MISMATCH', 'pid ' + pid + ' ' + info.exe);
    const argv = Array.isArray(info.argv) ? info.argv : (typeof info.cmdline === 'string' ? splitWinCmdline(info.cmdline) : null);
    if (!argv || !argv.length) throw new GuardError('PROC_CMDLINE_UNKNOWN', 'pid ' + pid);
    if (!P.isAbsolute(argv[0]) || !G.samePath(argv[0], wantExe)) throw new GuardError('PROC_CMDLINE_MISMATCH', 'pid ' + pid + ' program ' + JSON.stringify(argv[0]));
    const ds = [];
    for (let i = 1; i < argv.length; i++) {
      const a = argv[i];
      if (a === '-D') { ds.push(i + 1 < argv.length ? argv[++i] : ''); continue; }
      if (a.startsWith('-D')) { ds.push(a.slice(2)); continue; }
      if (/data_directory/i.test(a)) throw new GuardError('PROC_CMDLINE_MISMATCH', 'pid ' + pid + ' data_directory override ' + JSON.stringify(a));
    }
    if (ds.length !== 1) throw new GuardError('PROC_CMDLINE_MISMATCH', 'pid ' + pid + ' expected exactly one -D, got ' + ds.length);
    let ok = false;
    try { ok = P.isAbsolute(ds[0]) && G.samePath(ds[0], data); } catch (e) { ok = false; }
    if (!ok) throw new GuardError('PROC_CMDLINE_MISMATCH', 'pid ' + pid + ' -D ' + JSON.stringify(ds[0]));
    return { pid, exe: info.exe, data_arg: ds[0] };
  }
  /** Full validation used by stop, and repeated right before the delete. */
  function validateRun(o) {
    const root = checkRoot(o.root !== undefined ? o.root : P.dirname(G.rawPathOk(o.run, 'RUN')), false);
    const r = checkRun(o.run, root);
    const meta = readMarker(r.run);
    const data = checkMarker(meta, r, root, o.port !== undefined ? checkPort(o.port) : undefined);
    const dst = G.lstatOrNull(data);
    if (dst) G.canonicalDir(data, 'DATA');
    return { root, run: r.run, data, dataExists: !!dst, meta };
  }

  function sp(bin, exe, argv, opts) {
    const r = d.spawnSync(P.join(bin, exe + EXE), argv, Object.assign({ encoding: 'utf8', windowsHide: true }, opts || {}));
    return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), err: r.error ? String(r.error) : '' };
  }

  async function start(o) {
    const bin = checkBin(o.bin, ['pg_ctl', 'initdb', 'postgres']);
    const port = checkPort(o.port);
    const root = checkRoot(o.root, true);
    if (!(await d.portFree(port))) throw new GuardError('PORT_IN_USE', String(port));
    const stamp = d.now().toISOString().replace(/[-:.]/g, '');
    const nonce = d.randomHex(8);
    const name = 'run-' + stamp + '-p' + port + '-' + nonce;
    if (!RUN_RE.test(name)) throw new GuardError('RUN_NAME', name);
    const runDir = P.join(root, name);
    try { fs.mkdirSync(runDir); } catch (e) { throw new GuardError(e && e.code === 'EEXIST' ? 'RUN_EXISTS' : 'RUN_MKDIR_FAILED', runDir + ' ' + String(e && e.code)); }
    const r = checkRun(runDir, root);
    const data = P.join(r.run, 'data');
    const meta = { tool: TOOL_ID, tool_version: TOOL_VERSION, created: d.now().toISOString(), root, run_name: name, nonce, port, host: '127.0.0.1', data_name: 'data', data, synthetic_only: true, windows_service: false };
    fs.writeFileSync(P.join(r.run, MARKER), JSON.stringify(meta, null, 2) + '\n', { flag: 'wx' });
    if (G.lstatOrNull(data)) throw new FailError('DATA_PREEXISTS', data, { run: r.run });
    const init = sp(bin, 'initdb', ['-D', data, '-U', 'km_test', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
    if (init.code !== 0) throw new FailError('INITDB_FAILED', (init.out + init.err).trim().slice(0, 2000), { run: r.run });
    G.canonicalDir(data, 'DATA');
    // loopback only: listen address + hba
    fs.appendFileSync(P.join(data, 'postgresql.conf'), `\n# km disposable\nlisten_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = ''\nlog_timezone = 'Asia/Taipei'\ntimezone = 'UTC'\n`);
    fs.writeFileSync(P.join(data, 'pg_hba.conf'), 'host all km_test 127.0.0.1/32 trust\n');
    // stdio must NOT be piped here: the postmaster inherits pg_ctl's handles, and spawnSync would wait
    // for the long-running server to close them (observed hang 2026-12-18). Output goes to server.log.
    const st = d.spawnSync(P.join(bin, 'pg_ctl' + EXE), ['-D', data, '-l', P.join(r.run, 'server.log'), '-w', '-t', '60', 'start'], { stdio: 'ignore', windowsHide: true });
    if (st.status !== 0) {
      // a timed-out start may still have a postmaster on OUR data dir: stop only that one, keep the run dir
      let stopNote = 'no postmaster.pid';
      if (readPidfile(data)) stopNote = 'pg_ctl stop exit ' + sp(bin, 'pg_ctl', ['-D', data, '-m', 'immediate', '-w', '-t', '60', 'stop']).code;
      throw new FailError('PG_CTL_START_FAILED', 'exit ' + st.status + '; ' + stopNote + '; see server.log', { run: r.run });
    }
    const ver = sp(bin, 'postgres', ['--version']).out.trim();
    meta.server_version = ver; meta.started = d.now().toISOString();
    const spf = readPidfile(data);
    if (spf && Number.isInteger(spf.pid) && spf.pid > 0) meta.postmaster_pid = spf.pid; // stop also checks this PID
    G.plainFile(P.join(r.run, MARKER), 'MARKER');
    fs.writeFileSync(P.join(r.run, MARKER), JSON.stringify(meta, null, 2) + '\n');
    return { ok: true, run: r.run, url: `postgresql://km_test@127.0.0.1:${port}/postgres`, version: ver };
  }

  async function stop(o) {
    if (typeof o.bin !== 'string') throw new GuardError('BIN_NOT_ABSOLUTE', String(o.bin));
    const bin = checkBin(o.bin, ['pg_ctl', 'postgres']);
    const v = validateRun(o);
    const port = v.meta.port;
    const checks = { run: v.run, port, pgctl_exit: null, pid: null, pid_alive: null, port_listening: null, pidfile_remains: null, removed: false };
    const pf = v.dataExists ? readPidfile(v.data) : null;
    if (pf) {
      const enc = matchPidfileData(pf.dataBytes, v.data);
      checks.pidfile_data_encoding = enc.encoding;
      if (pf.port !== port) throw new GuardError('PIDFILE_PORT_MISMATCH', String(pf.port));
      if (!Number.isInteger(pf.pid) || pf.pid <= 0) throw new GuardError('PIDFILE_PID_INVALID', String(pf.pid));
      checks.identity = verifyProcess(pf.pid, bin, v.data);
      checks.pid = pf.pid;
      const s = sp(bin, 'pg_ctl', ['-D', v.data, '-m', 'fast', '-w', '-t', '60', 'stop']);
      checks.pgctl_exit = s.code; checks.pgctl_out = s.out.trim().slice(0, 500);
      if (s.code !== 0) throw new FailError('STOP_PGCTL_FAILED', 'exit ' + s.code, checks);
    } else {
      checks.pgctl_exit = 'SKIPPED_NO_PIDFILE';
    }
    const pids = [...new Set([pf && pf.pid, v.meta.postmaster_pid].filter((x) => Number.isInteger(x) && x > 0))];
    checks.pids_checked = pids;
    const alive = pids.filter((x) => d.pidAlive(x));
    checks.pid_alive = alive.length > 0;
    if (checks.pid_alive) throw new FailError('STOP_PID_ALIVE', alive.join(','), checks);
    checks.port_listening = !!(await d.portListening(port));
    if (checks.port_listening) throw new FailError('STOP_PORT_LISTENING', String(port), checks);
    checks.pidfile_remains = v.dataExists ? !!G.lstatOrNull(P.join(v.data, 'postmaster.pid')) : false;
    if (checks.pidfile_remains) throw new FailError('STOP_PIDFILE_REMAINS', v.data, checks);
    if (o.keep) return { ok: true, stopped: true, removed: false, checks };
    // re-validate everything right before the delete; any change since the first validation refuses
    let w;
    try { w = validateRun(o); } catch (e) { throw new FailError('DELETE_REVALIDATE_' + (e.code || 'ERROR'), e.detail || String(e), checks); }
    if (!G.samePath(w.run, v.run)) throw new FailError('DELETE_REVALIDATE_TARGET_CHANGED', w.run, checks);
    try { G.assertNoLinksInside(w.run); } catch (e) { throw new FailError(e.code || 'TREE_WALK_FAILED', e.detail || String(e), checks); }
    try { fs.rmSync(w.run, { recursive: true, force: false }); } catch (e) { throw new FailError('DELETE_ERROR', String(e && e.code), checks); }
    checks.removed = !G.lstatOrNull(w.run);
    if (!checks.removed) throw new FailError('DELETE_INCOMPLETE', w.run, checks);
    return { ok: true, stopped: true, removed: true, checks };
  }

  return { start, stop, validateRun, checkRoot, checkRun, matchPidfileData, verifyProcess, MARKER, RUN_RE, TOOL_ID, TOOL_VERSION };
}

function parseArgs(a) {
  const o = { cmd: a[0] };
  for (let i = 1; i < a.length; i++) {
    if (a[i] === '--keep') { o.keep = true; continue; }
    if (!/^--(bin|root|port|run)$/.test(a[i]) || i + 1 >= a.length) throw new GuardError('ARG_UNKNOWN', a[i]);
    o[a[i].slice(2)] = a[++i];
  }
  return o;
}

async function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.error('REFUSED: ' + e.message); return 2; }
  const L = createLauncher();
  try {
    if (o.cmd === 'start') { console.log(JSON.stringify(await L.start(o))); return 0; }
    if (o.cmd === 'stop') { const r = await L.stop(o); console.log(JSON.stringify(r)); return 0; }
    console.error('REFUSED: cmd must be start|stop'); return 2;
  } catch (e) {
    if (e instanceof FailError) { console.log(JSON.stringify({ ok: false, fail: e.code, detail: e.detail, kept: true, extra: e.extra })); console.error('FAIL: ' + e.message + ' (run dir kept)'); return 1; }
    console.error('REFUSED: ' + (e && e.message ? e.message : String(e))); return 2;
  }
}

if (require.main === module) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });

module.exports = { createLauncher, GuardError, FailError, MARKER, RUN_RE, TOOL_ID, TOOL_VERSION, ROOT_NAME, ROOT_PARENT_NAME, ACP_LABELS, splitWinCmdline, splitPidfileBytes, defaultSystemCodePage, defaultProcessInfo };
