'use strict';
// SKU-DEV-CONNECT-3 (from CONNECT-2) — C1-03 / C2-02 mandatory no-I/O guard for every offline step, loaded as `node --require <this file> ...` by
// tools/no-io-run.cjs (used by tools/run-all.cjs) and carried into every child Node process (node:test file runners take
// the parent's --require; mutant children / generators started through child_process get it inserted as their first
// argument). The environment's own preload options are never read or changed by this pack.
//
// Blocks, by throwing BEFORE anything is opened: net listen / connect (Server, Socket, net.connect / createConnection),
// tls.connect, http / https request / get / createServer().listen, http2.connect / createServer().listen, dgram bind /
// connect / send, dns lookups, global fetch / WebSocket / EventSource. The patched functions are made non-writable and
// non-configurable, and node:module syncBuiltinESMExports() makes `import { connect } from 'node:net'` see them too.
// child_process: only process.execPath (Node) and `git` with an allow-listed local sub-command may be started; every Node
// child gets this guard inserted as its first argument even if the caller passed its own env. Chrome, an SDK installer or a
// Dev server entry therefore cannot be started from the offline runner.
// C2-02 (Codex, CONNECT-2 review): every child_process entry checks its OPTIONS before the original function is called:
// shell (any truthy value), argv0, detached, uid / gid, windowsVerbatimArguments and every option key not on the allow-list
// are refused; execPath is refused on spawn / execFile and on fork unless it is exactly this Node (process.execPath); the
// program itself must be a string naming this Node, or git with an allow-listed local sub-command. ChildProcess.prototype
// .spawn (the class behind spawn / execFile / fork) refuses unless it is reached THROUGH one of these checked wrappers.
// Environment: a child always inherits this process's environment; a caller's env may add / override variables but
// cannot drop inherited ones, and a caller env that sets the Node preload option to a DIFFERENT value is refused (the
// guard compares, it never prints or stores that value). The command-line guard is always inserted.
// Recursive delete: fs.rmSync / fs.rm / fs.promises.rm / fs.rmdirSync with { recursive } only for a directory THIS process
// created with fs.mkdtempSync, directly under os.tmpdir(), with an approved test prefix.
//
// Evidence: on exit each process appends one JSON line { pid, step, guard: true, version, events } to KM_NO_IO_LOG. A step
// whose processes wrote no line ran WITHOUT the guard -> the runner fails that step. Any blocked attempt sets exit code 93.
// LIMITS (stated, not hidden): this is a JavaScript-level hook. It does not stop native addons, a process started outside
// Node's child_process API, or code that reaches internal bindings; it is a guard for this pack's own tests, not a sandbox.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const VERSION = 'km-no-io-guard/3';
if (globalThis.__KM_OFFLINE_IO_GUARD) return;                       // loaded once per process
const SELF = __filename;
const events = [];
function blocker(kind) {
  const fn = function () { events.push(kind); const e = new Error('OFFLINE_IO_BLOCKED ' + kind); e.code = 'OFFLINE_IO_BLOCKED'; throw e; };
  Object.defineProperty(fn, 'kmOfflineGuard', { value: kind });
  return fn;
}
function lock(obj, key, kind) {
  if (!obj) return;
  Object.defineProperty(obj, key, { value: blocker(kind), writable: false, configurable: false, enumerable: true });
}
const net = require('node:net'), tls = require('node:tls'), http = require('node:http'), https = require('node:https'), http2 = require('node:http2');
const dgram = require('node:dgram'), dns = require('node:dns');
lock(net.Server.prototype, 'listen', 'net.listen');
lock(net.Socket.prototype, 'connect', 'net.connect');
lock(net, 'connect', 'net.connect'); lock(net, 'createConnection', 'net.createConnection');
lock(tls, 'connect', 'tls.connect');
for (const [m, n] of [[http, 'http'], [https, 'https']]) { lock(m, 'request', n + '.request'); lock(m, 'get', n + '.get'); }
lock(http2, 'connect', 'http2.connect');
lock(dgram.Socket.prototype, 'bind', 'udp.bind'); lock(dgram.Socket.prototype, 'connect', 'udp.connect'); lock(dgram.Socket.prototype, 'send', 'udp.send');
for (const k of ['lookup', 'lookupService', 'resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveTxt', 'resolveSrv', 'resolveMx', 'reverse']) lock(dns, k, 'dns.' + k);
if (dns.promises) for (const k of ['lookup', 'lookupService', 'resolve', 'resolve4', 'resolve6', 'resolveAny']) lock(dns.promises, k, 'dns.promises.' + k);
for (const g of ['fetch', 'WebSocket', 'EventSource']) Object.defineProperty(globalThis, g, { value: blocker(g), writable: false, configurable: false });

// ---------------------------------------------------------------- child processes
const NODE = path.resolve(process.execPath).toLowerCase();
const GIT_OK = new Set(['apply', '--no-optional-locks']);
function allowed(file, args) {
  if (typeof file !== 'string' || file === '') return false;                 // a URL / Buffer / object program is refused
  if (path.resolve(file).toLowerCase() === NODE) return true;
  if (/^git(\.exe)?$/i.test(file) && Array.isArray(args) && GIT_OK.has(String(args[0]))) {   // bare 'git' only (no path tricks)
    const a = args.map(String);
    if (a[0] === '--no-optional-locks') return a[1] === 'diff' && a.includes('--no-index');     // make-page-patches: local file diff
    return true;                                                                                 // check-page-apply: apply in an OS-temp copy
  }
  return false;
}
// C2-02: option keys a child may carry. Anything else (shell, argv0, detached, uid, gid, windowsVerbatimArguments, an
// unknown key) is refused BEFORE the original function runs. fork alone may carry execArgv / silent / serialization and an
// execPath that is exactly this Node.
const OPT_OK = new Set(['cwd', 'env', 'stdio', 'encoding', 'timeout', 'maxBuffer', 'killSignal', 'windowsHide', 'input', 'signal']);
const FORK_OPT_OK = new Set(['execArgv', 'silent', 'serialization', 'execPath']);
const PRELOAD_KEY = 'NODE_OPTIONS';
function optionProblem(name, opts) {
  if (opts === undefined || opts === null) return null;
  if (typeof opts !== 'object') return 'options-not-object';
  for (const k of Object.keys(opts)) {
    const v = opts[k];
    if (k === 'shell') { if (v) return 'shell'; continue; }                   // shell:false / undefined is the default
    if (k === 'execPath') {
      if (name !== 'fork') return 'execPath';
      if (typeof v !== 'string' || path.resolve(v).toLowerCase() !== NODE) return 'execPath';
      continue;
    }
    if (k === 'execArgv') { if (name !== 'fork' || !Array.isArray(v) || v.some(x => typeof x !== 'string')) return 'execArgv'; continue; }
    if (OPT_OK.has(k) || (name === 'fork' && FORK_OPT_OK.has(k))) continue;
    return 'option:' + k;
  }
  if (opts.env !== undefined && opts.env !== null) {
    if (typeof opts.env !== 'object') return 'env-not-object';
    for (const k of Object.keys(opts.env)) if (k.toUpperCase() === PRELOAD_KEY && opts.env[k] !== process.env[PRELOAD_KEY]) return 'env-preload-changed';
  }
  return null;
}
// a Node child gets the guard as its FIRST command-line argument (--require <this file>); the environment's preload
// options are never read out, printed or rewritten by this pack, so whatever the workstation preloads stays as it was
function withGuardArgs(file, args) {
  if (path.resolve(String(file || '')).toLowerCase() !== NODE) return args;
  for (let i = 0; i < args.length - 1; i++) if (args[i] === '--require' && path.resolve(String(args[i + 1])) === SELF) return args;
  return ['--require', SELF].concat(args);
}
function withLogEnv(opts) {                                  // inherited environment + the caller's additions + evidence variables
  const o = Object.assign({}, opts || {});
  const env = Object.assign({}, process.env, o.env || {});   // C2-02: a caller env can add, never drop, inherited variables
  if (!env.KM_NO_IO_LOG && process.env.KM_NO_IO_LOG) env.KM_NO_IO_LOG = process.env.KM_NO_IO_LOG;
  if (!env.KM_NO_IO_STEP && process.env.KM_NO_IO_STEP) env.KM_NO_IO_STEP = process.env.KM_NO_IO_STEP;
  o.env = env; return o;
}
function refuse(name, file, why) {
  events.push('child_process.' + name + ':' + (why || path.basename(String(file || ''))));
  const e = new Error('OFFLINE_IO_BLOCKED child_process.' + name + ' ' + (why || path.basename(String(file || '')))); e.code = 'OFFLINE_IO_BLOCKED'; throw e;
}
let through = 0;                                             // >0 only while a checked wrapper is calling the original
function viaWrapper(fn) { through++; try { return fn(); } finally { through--; } }
function wrap(name) {
  const orig = cp[name];
  const fn = function (file, a, b) {                     // (file, args?, options?) normalised; callbacks are not used in this pack
    const args = Array.isArray(a) ? a : [];
    const opts = Array.isArray(a) ? b : (typeof a === 'function' ? undefined : a);
    if (!allowed(file, args)) refuse(name, file);
    const why = optionProblem(name, opts); if (why) refuse(name, file, why);
    if (args.some(x => typeof x !== 'string')) refuse(name, file, 'non-string-argument');
    return viaWrapper(() => orig.call(cp, file, withGuardArgs(file, args), withLogEnv(opts && typeof opts === 'object' ? opts : {})));
  };
  Object.defineProperty(fn, 'kmOfflineGuard', { value: 'child_process.' + name });
  Object.defineProperty(cp, name, { value: fn, writable: false, configurable: false, enumerable: true });
}
for (const n of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) wrap(n);
for (const n of ['exec', 'execSync']) Object.defineProperty(cp, n, { value: blocker('child_process.' + n + ' (shell)'), writable: false, configurable: false, enumerable: true });
{ const orig = cp.fork; Object.defineProperty(cp, 'fork', { value: function (mod, a, b) {
  const args = Array.isArray(a) ? a : []; const opts = Array.isArray(a) ? b : (typeof a === 'function' ? undefined : a);
  if (typeof mod !== 'string' || mod === '') refuse('fork', mod, 'module-not-string');
  const why = optionProblem('fork', opts); if (why) refuse('fork', mod, why);
  if (args.some(x => typeof x !== 'string')) refuse('fork', mod, 'non-string-argument');
  const o = withLogEnv(opts && typeof opts === 'object' ? opts : {});
  o.execPath = process.execPath;                                            // always this Node, never a caller's program
  o.execArgv = withGuardArgs(process.execPath, (o.execArgv || process.execArgv).slice());
  return viaWrapper(() => orig.call(cp, mod, args, o));
}, writable: false, configurable: false, enumerable: true }); }
if (cp.ChildProcess && cp.ChildProcess.prototype && typeof cp.ChildProcess.prototype.spawn === 'function') {
  const orig = cp.ChildProcess.prototype.spawn;
  // Node's own test runner starts its file runners with the INTERNAL spawn (not the exported, wrapped one), so this class
  // method is where those children are checked: outside a checked wrapper the normalised options must name this Node as the
  // program (a shell would appear here as the shell program), not be detached, and already carry this guard on the command
  // line (node:test passes the parent's --require on); otherwise refused.
  Object.defineProperty(cp.ChildProcess.prototype, 'spawn', { value: function (o) {
    if (!through) {
      const file = o && typeof o.file === 'string' ? o.file : '';
      const args = o && Array.isArray(o.args) ? o.args.slice(1).map(String) : [];
      let guarded = false; for (let i = 0; i < args.length - 1; i++) if (args[i] === '--require' && path.resolve(args[i + 1]) === SELF) guarded = true;
      if (file === '' || path.resolve(file).toLowerCase() !== NODE) refuse('ChildProcess.spawn', file, 'program-not-node');
      if (o.detached) refuse('ChildProcess.spawn', file, 'detached');
      if (o.windowsVerbatimArguments) refuse('ChildProcess.spawn', file, 'windowsVerbatimArguments');
      if (!guarded) refuse('ChildProcess.spawn', file, 'guard-missing');
    }
    return orig.call(this, o);
  }, writable: false, configurable: false, enumerable: false });
}

// ---------------------------------------------------------------- recursive delete only for own OS-temp test dirs
const PREFIXES = ['kmc2mut-', 'kmpk2cf-', 'kmpk1ap-', 'kmc2guard-'];
const owned = new Set(), TMP = path.resolve(os.tmpdir()).toLowerCase();
const mkdtemp = fs.mkdtempSync;
Object.defineProperty(fs, 'mkdtempSync', { value: function (prefix, o) {
  const p = path.resolve(String(prefix));
  if (path.dirname(p).toLowerCase() !== TMP || !PREFIXES.some(x => path.basename(p).startsWith(x))) return blocker('mkdtemp:unapproved-root')();
  const made = mkdtemp.call(fs, prefix, o); owned.add(path.resolve(made).toLowerCase()); return made;
}, writable: false, configurable: false, enumerable: true });
function rmOk(p, o) {
  if (!o || !o.recursive) return true;
  const t = path.resolve(String(p)).toLowerCase();
  return path.dirname(t) === TMP && owned.has(t);
}
for (const n of ['rmSync', 'rmdirSync']) { const orig = fs[n]; Object.defineProperty(fs, n, { value: function (p, o) { if (!rmOk(p, o)) return blocker('fs.' + n + ':unapproved-recursive')(); return orig.call(fs, p, o); }, writable: false, configurable: false, enumerable: true }); }
{ const orig = fs.rm; Object.defineProperty(fs, 'rm', { value: function (p, o, cb) { if (!rmOk(p, typeof o === 'object' ? o : null)) return blocker('fs.rm:unapproved-recursive')(); return orig.call(fs, p, o, cb); }, writable: false, configurable: false, enumerable: true }); }
{ const orig = fs.promises.rm; Object.defineProperty(fs.promises, 'rm', { value: function (p, o) {
  if (!rmOk(p, o)) { events.push('fs.promises.rm:unapproved-recursive'); return Promise.reject(Object.assign(new Error('OFFLINE_IO_BLOCKED fs.promises.rm'), { code: 'OFFLINE_IO_BLOCKED' })); }
  return orig.call(fs.promises, p, o);
}, writable: false, configurable: false, enumerable: true }); }

require('node:module').syncBuiltinESMExports();
Object.defineProperty(globalThis, '__KM_OFFLINE_IO_GUARD', { value: VERSION, writable: false, configurable: false });
// read-only view for tests that would otherwise install their own spy (they cannot: the blockers are locked)
Object.defineProperty(globalThis, '__KM_OFFLINE_IO_EVENTS', { value: function () { return events.slice(); }, writable: false, configurable: false });
process.on('exit', () => {
  if (process.env.KM_NO_IO_LOG) {
    try { fs.appendFileSync(process.env.KM_NO_IO_LOG, JSON.stringify({ pid: process.pid, step: process.env.KM_NO_IO_STEP || null, guard: true, version: VERSION, events }) + '\n'); } catch (e) { process.exitCode = 94; }
  }
  if (events.length) process.exitCode = 93;
});
