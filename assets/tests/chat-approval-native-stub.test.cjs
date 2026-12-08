'use strict';
/*
 * Chat approval notifier R7 - the candidate Apps Script native adapters against STAND-IN services.
 *
 * Nothing here touches a network, a webhook or any Google service. PropertiesService, LockService,
 * SpreadsheetApp, UrlFetchApp, Utilities, Logger and console are stand-ins defined in this file
 * and placed in a vm context together with the four candidate files (core, wrapper, HTTP adapter,
 * native adapters). Every address, token and id is synthetic; the webhook strings only have the
 * shape of one and are never requested.
 *
 * What these tests can show: that the master switch is OFF unless set exactly, and OFF costs one
 * property read and nothing else; what the native layer hands to each service; which outcome
 * class each answer ends in; that no report or log holds a secret; that redirects are refused;
 * that a busy lock stops the scan; and that the file is named by no router, manifest, bundle or
 * trigger file. What they cannot show: how the real services behave (lock semantics across
 * instances, property consistency, fetch timeouts, redirect handling, sheet read cost). Those are
 * NOT VERIFIED.
 *
 * R11 adds: the public no-parameter entry kmChatApprovalReminderRun (manual run / future trigger
 * target, no trigger is created) and its one fixed-format report line on the console. The silent
 * private scan kmChatApprovalNativeScan_ still writes nothing to any log. Whether the real editor,
 * a real trigger or a real client page can or cannot call either function is NOT VERIFIED here.
 *
 * Run:  node --test assets/tests/chat-approval-native-stub.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const CAND = path.join(__dirname, '..', 'specs', 'candidates');
const CORE_PATH = path.join(CAND, 'chat-approval', 'chat-approval-cooldown-core.js');
const WRAP_PATH = path.join(CAND, 'chat-approval-wrapper', 'chat-approval-wrapper-candidate.js');
const ADAPT_PATH = path.join(CAND, 'chat-approval-http-adapter', 'chat-approval-http-adapter-candidate.js');
const NATIVE_PATH = path.join(CAND, 'chat-approval-native', 'chat-approval-native-adapter-candidate.js');
const CR = String.fromCharCode(13), LF = String.fromCharCode(10), BACKSLASH = String.fromCharCode(92);
function readLf(p) { return fs.readFileSync(p, 'utf8').split(CR).join(''); }
const CORE_SRC = readLf(CORE_PATH), WRAP_SRC = readLf(WRAP_PATH), ADAPT_SRC = readLf(ADAPT_PATH);
const NATIVE_SRC = readLf(NATIVE_PATH);

// ------------------------------------------------------------------ synthetic values

const TOKEN = 'SYNTHETICTOKENNATIVE', KEY = 'synthetickeynative', SPACE = 'SYNTHETIC-NATIVE';
const HOOK = 'https://chat.googleapis.com/v1/spaces/' + SPACE + '/messages?key=' + KEY + '&token=' + TOKEN;
const MENTION = '100000000000000000077';
const LEAK_EXC = 'EXCEPTIONTEXTMARKER', LEAK_BODY = 'RESPONSEBODYMARKER';
// Synthetic, built from pieces so no file holds an address-shaped literal. TOKEN is upper-case
// letters only: it has the SHAPE of a code word, so only a fixed list of code words can stop it.
const EMAIL = 'SYNTHETIC.PERSON' + String.fromCharCode(64) + 'EXAMPLE.INVALID';
const SECRETS = [TOKEN, KEY, SPACE, MENTION, LEAK_EXC, LEAK_BODY, EMAIL, 'googleapis', 'https:', 'html'];
// R17-H2: the Production database fingerprint, read from the public router's Production profile
// (01_router.gs RTR_PRODUCTION_PROFILE_.db_fp: first 16 hex of SHA-256 of the bound spreadsheet id).
// The two database ids below are synthetic labels, not ids.
const ROUTER_SRC = fs.readFileSync(path.join(__dirname, '..', 'specs', 'active', 'apps-script', '01_router.gs'), 'utf8');
const PROD_FP = (function () {
  const prof = ROUTER_SRC.split('var RTR_PRODUCTION_PROFILE_ = {')[1];
  const m = prof && /"db_fp":\s*"([0-9a-f]{16})"/.exec(prof);
  if (!m) throw new Error('01_router.gs: RTR_PRODUCTION_PROFILE_.db_fp not found');
  return m[1];
})();
const PROD_DB_ID = 'SYNTHETIC-PRODUCTION-DB', OTHER_DB_ID = 'SYNTHETIC-SANDBOX-DB';
// R17-H2b (Codex review 12.4 H): TEST is not "any non-Production database". It runs only on the
// approved Sandbox database and only towards the approved TEST Space. The approvals are two
// operator-filled Script Properties holding 16-hex fingerprints (first 16 hex of SHA-256 of the
// bound spreadsheet id / of the Space id inside the TEST webhook). Values never reach a report.
function fp16(text) { return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex').slice(0, 16); }
const APPROVED_DB_FP = fp16(OTHER_DB_ID), APPROVED_SPACE_FP = fp16(SPACE);
const COPY_DB_ID = 'SYNTHETIC-COPIED-PROJECT-DB', OTHER_SPACE = 'SYNTHETIC-OTHER-SPACE';
const OTHER_HOOK = 'https://chat.googleapis.com/v1/spaces/' + OTHER_SPACE + '/messages?key=' + KEY + '&token=' + TOKEN;
SECRETS.push(APPROVED_DB_FP, APPROVED_SPACE_FP, OTHER_SPACE);
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const BASE = Date.UTC(2026, 10, 27, 0, 0, 0, 0) - 8 * HOUR;          // 2026-11-27 00:00 Taipei
function T(day, h, m) { return BASE + day * DAY + h * HOUR + (m || 0) * MIN; }
const HEADER = ['shipping_plan_id', 'parent_shipping_plan_id', 'shipping_plan_no', 'status', 'plan_version', 'submitted_at', 'completed_at'];
function planRow(id, submitted) { return [id, id, 'WSP-' + id, 'pending_approval', 1, submitted, '']; }

function okText(n) { return JSON.stringify({ name: 'spaces/' + SPACE + '/messages/M' + n + LEAK_BODY }); }
function errText(code) { return JSON.stringify({ error: { code: code, message: LEAK_BODY + ' ' + HOOK } }); }
function response(status, text) {
  return { getResponseCode: function () { return status; }, getContentText: function () { return text; }, getHeaders: function () { return {}; } };
}
const OK = function (u, o, n) { return response(200, okText(n)); };

// ------------------------------------------------------------------ the stand-in world

// cfg: { enabled, mode, hook, mention, serve, rows, ... options below }
function world(nativeSrc, cfg) {
  cfg = cfg || {};
  const W = { now: T(0, 13), held: null, lies: 0, fetch: [], gets: [], sets: [], lockCalls: 0, sheetCalls: [], uuids: 0, logs: [], ssCalls: 0, envCalls: [] };
  // R17-H2: which database the project is bound to. Default: the one its mode belongs to.
  W.env = cfg.env !== undefined ? cfg.env : (cfg.mode === 'TEST' ? 'NON_PRODUCTION' : 'PRODUCTION');
  const store = new Map();
  if (cfg.enabled !== undefined) store.set('KM_CHAT_APPROVAL_ENABLED', cfg.enabled);
  if (cfg.mode !== undefined) store.set('KM_CHAT_APPROVAL_MODE', cfg.mode);
  if (cfg.hook !== undefined) store.set('KM_CHAT_APPROVAL_' + (cfg.mode || 'LIVE') + '_WEBHOOK_URL', cfg.hook);
  if (cfg.mention !== undefined) store.set('KM_CHAT_APPROVAL_' + (cfg.mode || 'LIVE') + '_MENTION_USER_ID', cfg.mention);
  if (cfg.testDbFp !== undefined) store.set('KM_CHAT_APPROVAL_TEST_DB_FP', cfg.testDbFp);
  if (cfg.testSpaceFp !== undefined) store.set('KM_CHAT_APPROVAL_TEST_SPACE_FP', cfg.testSpaceFp);
  if (cfg.testSendLimit !== undefined) store.set('KM_CHAT_APPROVAL_TEST_SEND_LIMIT', cfg.testSendLimit);
  if (cfg.testPlanFp !== undefined) store.set('KM_CHAT_APPROVAL_TEST_PLAN_FP', cfg.testPlanFp);
  W.store = store;
  W.rows = cfg.rows || [planRow('P1', '2026-11-27 08:00:00')];
  W.serve = cfg.serve || OK;

  const scriptProps = {
    getProperty: function (k) {
      W.gets.push(k); if (cfg.getThrows) throw new Error(LEAK_EXC + HOOK);
      // R17-H2d: a mode that changes between two reads (another editor, mid-run)
      if (k === 'KM_CHAT_APPROVAL_MODE' && cfg.modeSeq) return cfg.modeSeq.length > 1 ? cfg.modeSeq.shift() : cfg.modeSeq[0];
      return store.has(k) ? store.get(k) : null;
    },
    setProperty: function (k, v) { W.sets.push(k); store.set(k, String(v)); return scriptProps; }
  };
  function newLock() {
    const me = {
      tryLock: function () {
        // R17-H2d review: another run completes between this run's pre-lock checks and its lock
        if (cfg.beforeLock && !W.beforeLockDone) { W.beforeLockDone = true; cfg.beforeLock(W); }
        W.lockCalls++; if (cfg.tryLockThrows) throw new Error(LEAK_EXC + HOOK); if (W.held !== null) return false; W.held = me; return true; },
      releaseLock: function () { if (W.held === me) { W.held = null; if (W.lies > 0) { W.lies--; me.lying = true; } } },
      hasLock: function () { if (me.lying) { me.lying = false; return true; } return W.held === me; }
    };
    return me;
  }
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length === 0) super(W.now); else super(...a); } static now() { return W.now; } }
  const sb = {
    PropertiesService: { getScriptProperties: function () { if (cfg.storeThrows) throw new Error(LEAK_EXC); return scriptProps; } },
    LockService: { getScriptLock: function () { return newLock(); } },
    SpreadsheetApp: {
      // R17-H2 (intended stand-in change): the environment check reads the bound spreadsheet's id
      // before the lock. Every getActiveSpreadsheet call is counted in W.ssCalls; W.sheetCalls keeps
      // recording the shipping_plans DATA read only (it logs 'getActiveSpreadsheet' when a sheet is
      // asked for, as before), and the id/digest reads are recorded in W.envCalls.
      getActiveSpreadsheet: function () {
        W.ssCalls++;
        if (cfg.envNoSpreadsheet) return null;
        return {
          getId: function () {
            W.envCalls.push('getId');
            if (cfg.envIdThrows) throw new Error(LEAK_EXC + HOOK);
            if (cfg.envId !== undefined) return cfg.envId;
            return W.env === 'PRODUCTION' ? PROD_DB_ID : OTHER_DB_ID;
          },
          getSheetByName: function (n) {
            W.sheetCalls.push('getActiveSpreadsheet');
            W.sheetCalls.push('getSheetByName:' + n);
            if (cfg.noSheet || n !== 'shipping_plans') return null;
            const range = { getValues: function () { W.sheetCalls.push('getValues'); if (cfg.valuesThrows) throw new Error(LEAK_EXC + HOOK + EMAIL); return [(W.header || HEADER).slice()].concat(W.rows.map(function (r) { return r.slice(); })); } };
            return new Proxy({ getDataRange: function () { W.sheetCalls.push('getDataRange'); return range; } }, {
              get: function (o, p) { if (!(p in o)) W.sheetCalls.push('UNEXPECTED:' + String(p)); return o[p]; }
            });
          }
        };
      }
    },
    UrlFetchApp: { fetch: function (url, options) { W.fetch.push({ url: url, options: JSON.parse(JSON.stringify(options)) }); return W.serve(url, options, W.fetch.length - 1); } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
      // Stand-in digest returning signed bytes like the real service. The synthetic Production id
      // maps to the Production fingerprint (a stand-in cannot find a real preimage); every other
      // text gets its real SHA-256.
      computeDigest: function (alg, text, cs) {
        W.envCalls.push('computeDigest');
        if (cfg.digestThrows) throw new Error(LEAK_EXC);
        if (alg !== 'SHA_256' || cs !== 'UTF_8') throw new Error('stand-in: unexpected digest arguments');
        const buf = text === PROD_DB_ID ? Buffer.concat([Buffer.from(PROD_FP, 'hex'), Buffer.alloc(24)]) : crypto.createHash('sha256').update(String(text), 'utf8').digest();
        return Array.prototype.map.call(buf, function (b) { return b > 127 ? b - 256 : b; });
      },
      getUuid: function () { W.uuids++; if (cfg.uuid !== undefined) return cfg.uuid(); return ('00000000' + W.uuids).slice(-8) + '-bbbb-4ccc-8ddd-eeeeeeeeeeee'; } },
    Logger: { log: function () { W.logs.push(Array.prototype.slice.call(arguments).join(' ')); } },
    console: {},
    Date: FakeDate
  };
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (k) { sb.console[k] = function () { W.logs.push(Array.prototype.slice.call(arguments).join(' ')); }; });
  const ctx = vm.createContext(sb);
  if (cfg.siblings !== false) [CORE_SRC, WRAP_SRC, ADAPT_SRC].forEach(function (s) { vm.runInContext(s, ctx); });
  vm.runInContext(nativeSrc, ctx);
  W.ctx = ctx;
  W.scan = function (at) {
    if (at !== undefined) W.now = at;
    const r = JSON.parse(JSON.stringify(vm.runInContext('kmChatApprovalNativeScan_()', ctx)));
    assertClean(r, 'report'); assertNoLogs(W);
    return r;
  };
  // R11: the public manual/trigger entry, called with whatever arguments a caller may pass.
  // Returns the answer and the log lines this one call wrote.
  W.run = function (args, at) {
    if (at !== undefined) W.now = at;
    assert.equal(vm.runInContext('typeof kmChatApprovalReminderRun', ctx), 'function', 'the public entry kmChatApprovalReminderRun exists');
    const before = W.logs.length;
    ctx.__args = args || [];
    const r = JSON.parse(JSON.stringify(vm.runInContext('kmChatApprovalReminderRun.apply(null, __args)', ctx)));
    const lines = W.logs.slice(before);
    assertClean(r, 'run answer'); assertClean(lines, 'run log');
    return { report: r, lines: lines };
  };
  // scanWith with chosen modules (stand-in wrapper / http modules for the guard tests)
  W.scanWith = function (mods) {
    ctx.__mods = mods;
    return JSON.parse(JSON.stringify(vm.runInContext('KMChatApprovalNative.scanWith({ PropertiesService: PropertiesService, LockService: LockService, SpreadsheetApp: SpreadsheetApp, UrlFetchApp: UrlFetchApp, Utilities: Utilities }, __mods)', ctx)));
  };
  W.state = function () {
    const core = vm.runInContext('KMChatApprovalCooldown', ctx);
    const p = core.parseState(store.get('KM_CHATN_' + (cfg.mode || 'LIVE') + '_STATE'), cfg.mode || 'LIVE');
    return p.status === 'OK' ? p.state : null;
  };
  return W;
}
function live(nativeSrc, extra) {
  const c = { enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION };
  Object.keys(extra || {}).forEach(function (k) { c[k] = extra[k]; });
  return world(nativeSrc, c);
}

function assertClean(x, label) {
  let s;
  if (x instanceof Error || (x && typeof x === 'object' && typeof x.stack === 'string')) s = [x.name, x.message, String(x.stack), JSON.stringify(x)].join('|');
  else s = JSON.stringify(x);
  SECRETS.forEach(function (w) { assert.equal(s.indexOf(w), -1, label + ': must not contain ' + w); });
}
function assertNoLogs(W) { assert.deepEqual(W.logs, [], 'nothing is written to Logger or console'); }

// R11 report line: one line, fixed prefix, fixed keys in a fixed order, and every value either a
// code word from the candidate's fixed list, a bounded count (0..100000), '-' or the UTC time.
const LINE_PREFIX = 'KM_CHAT_APPROVAL_REPORT';
const LINE_KEYS = ['v', 'at', 'layer', 'enabled', 'mode', 'outcome', 'reason', 'decision', 'delivery', 'deliveryDetail', 'httpCalls', 'httpStatus',
  'stateWrite', 'reservation', 'outcomeWrite', 'lockReleaseFailed', 'health', 'degraded', 'pendingCount', 'newCount', 'childRows', 'invalidRows', 'duplicateRows'];
function parseLine(line, codes) {
  assert.equal(typeof line, 'string', 'a report line is text');
  assertClean(line, 'report line');
  const parts = line.split(' ');
  assert.equal(parts[0], LINE_PREFIX, 'fixed prefix');
  const kv = parts.slice(1).map(function (p) { const i = p.indexOf('='); assert.ok(i > 0, 'key=value: ' + p); return [p.slice(0, i), p.slice(i + 1)]; });
  assert.deepEqual(kv.map(function (x) { return x[0]; }), LINE_KEYS, 'fixed keys in a fixed order');
  const o = {};
  kv.forEach(function (x) { o[x[0]] = x[1]; });
  assert.equal(o.v, '1');
  assert.ok(/^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z|-)$/.test(o.at), 'time is UTC to the second or -: ' + o.at);
  kv.slice(2).forEach(function (x) {
    const v = x[1];
    const ok = v === '-' || /^(0|[1-9][0-9]{0,5})$/.test(v) && Number(v) <= 100000 || (codes ? codes.indexOf(v) !== -1 : /^[A-Z][A-Z0-9_]{0,63}$/.test(v));
    assert.ok(ok, 'field ' + x[0] + ' holds a fixed code word or a bounded count, not ' + JSON.stringify(v));
  });
  return o;
}
function oneLine(out, codes) {
  assert.equal(out.lines.length, 1, 'exactly one report line per run');
  return parseLine(out.lines[0], codes);
}
function assertQuiet(W, label) {
  assert.equal(W.fetch.length, 0, label + ': no fetch'); assert.deepEqual(W.sets, [], label + ': no property write');
}

// ------------------------------------------------------------------ scenarios (each takes the native source under test)

const S = {};

S['default OFF: without the exact switch value nothing but the switch is read; zero fetch, zero writes, zero lock, sheet or id'] = function (src) {
  const values = [undefined, '', 'enabled', 'Enabled', 'true', 'TRUE', '1', 'ON', 'YES', ' ENABLED', 'ENABLED ', 'ENABLED' + LF, 'LIVE', 'DISABLED'];
  values.forEach(function (v, i) {
    const W = world(src, { enabled: v, mode: 'LIVE', hook: HOOK, mention: MENTION });
    const r = W.scan();
    assert.equal(r.outcome, 'DISABLED', 'value ' + i); assert.equal(r.reason, 'MASTER_SWITCH_OFF', 'value ' + i);
    assert.equal(r.enabled, false); assert.equal(r.httpCalls, 0);
    assertQuiet(W, 'value ' + i);
    assert.deepEqual(W.gets, ['KM_CHAT_APPROVAL_ENABLED'], 'value ' + i + ': only the switch is read');
    assert.equal(W.lockCalls, 0); assert.deepEqual(W.sheetCalls, []); assert.equal(W.uuids, 0);
  });
  // a switch that cannot be read is OFF too
  [{ getThrows: true }, { storeThrows: true }].forEach(function (o, i) {
    const W = world(src, Object.assign({ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION }, o));
    const r = W.scan();
    assert.equal(r.outcome, 'DISABLED', 'unreadable ' + i); assert.equal(r.reason, 'SWITCH_UNREADABLE', 'unreadable ' + i);
    assertQuiet(W, 'unreadable ' + i); assert.equal(W.lockCalls, 0); assert.deepEqual(W.sheetCalls, []);
  });
};

S['switch on but not configured: missing candidate files, mode off, or no webhook all stop with zero fetch and zero writes'] = function (src) {
  const W1 = world(src, { enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, siblings: false });
  const r1 = W1.scan();
  assert.equal(r1.outcome, 'NOT_CONFIGURED'); assert.equal(r1.reason, 'CANDIDATE_FILES_MISSING'); assertQuiet(W1, 'no siblings');
  const W2 = world(src, { enabled: 'ENABLED' });
  const r2 = W2.scan();
  assert.equal(r2.outcome, 'OFF'); assertQuiet(W2, 'mode absent'); assert.equal(W2.lockCalls, 0);
  const W3 = world(src, { enabled: 'ENABLED', mode: 'LIVE', mention: MENTION });
  const r3 = W3.scan();
  assert.equal(r3.outcome, 'NOT_CONFIGURED'); assert.equal(r3.reason, 'WEBHOOK_MISSING'); assertQuiet(W3, 'no webhook');
  const W4 = world(src, { enabled: 'ENABLED', mode: 'LIVE', hook: HOOK });
  assert.equal(W4.scan().outcome, 'NOT_CONFIGURED'); assertQuiet(W4, 'no mention');
};

// R17-H2 (CHAT-E2E 11.1.4/5): a mode is bound to the database the project is bound to. LIVE runs only
// on the Production database (fingerprint of 01_router.gs RTR_PRODUCTION_PROFILE_.db_fp); TEST runs
// only on any other database. A Sandbox project switched to LIVE must never post (it would put
// Sandbox plans into the formal Space); a Production project in TEST must never post real plan
// numbers into the TEST Space. Unknown = refused. All refusals happen before the lock, with zero
// fetch, zero writes, zero sheet data read and zero worker id.
// R17-H2d: TEST also needs the designated plan (KM_CHAT_APPROVAL_TEST_PLAN_FP); the default world's
// one pending row is P1, so the default TEST world designates P1.
function testWorld(src, extra) {
  const c = { enabled: 'ENABLED', mode: 'TEST', hook: HOOK, mention: MENTION, testDbFp: APPROVED_DB_FP, testSpaceFp: APPROVED_SPACE_FP, testPlanFp: fp16('P1') };
  Object.keys(extra || {}).forEach(function (k) { c[k] = extra[k]; });
  return world(src, c);
}
function assertRefusedBeforeLock(W, r, reason, label) {
  assert.equal(r.outcome, 'WRONG_ENVIRONMENT', label + ': outcome'); assert.equal(r.reason, reason, label + ': reason');
  assert.equal(r.httpCalls, 0, label + ': httpCalls');
  assertQuiet(W, label); assert.equal(W.lockCalls, 0, label + ': no lock'); assert.deepEqual(W.sheetCalls, [], label + ': no sheet data read');
  assert.equal(W.uuids, 0, label + ': no worker id');
}
S['wrong environment: LIVE outside the Production database and TEST inside it are refused before the lock; zero fetch, zero writes'] = function (src) {
  // Sandbox project (any non-Production database) switched to LIVE with a LIVE webhook: refused.
  const W1 = live(src, { env: 'NON_PRODUCTION' });
  assertRefusedBeforeLock(W1, W1.scan(), 'LIVE_OUTSIDE_PRODUCTION', 'sandbox LIVE');
  assert.deepEqual(W1.envCalls, ['getId', 'computeDigest'], 'the id is read and hashed, nothing else');
  // the same refusal through the public entry: one report line naming the refusal, still zero fetch
  const W1b = live(src, { env: 'NON_PRODUCTION' });
  const out = W1b.run([]);
  const line = oneLine(out);
  assert.equal(line.outcome, 'WRONG_ENVIRONMENT'); assert.equal(line.reason, 'LIVE_OUTSIDE_PRODUCTION'); assert.equal(line.httpCalls, '0');
  assertQuiet(W1b, 'sandbox LIVE run');
  // Production database in TEST mode: refused.
  const W2 = testWorld(src, { env: 'PRODUCTION' });
  assertRefusedBeforeLock(W2, W2.scan(), 'TEST_IN_PRODUCTION', 'production TEST');
  // The matching pairs still send (positive controls).
  const W3 = live(src, { env: 'PRODUCTION' });
  assert.equal(W3.scan().outcome, 'SEND_ACCEPTED', 'LIVE on the Production database');
  const W4 = testWorld(src, { env: 'NON_PRODUCTION' });
  const r4 = W4.scan();
  assert.equal(r4.outcome, 'SEND_ACCEPTED', 'TEST on a non-Production database'); assert.equal(r4.mode, 'TEST');
  W4.sets.forEach(function (k) { assert.equal(k, 'KM_CHATN_TEST_STATE', 'TEST writes only its own state'); });
};
S['wrong environment: an environment that cannot be established is refused for both modes; the error text goes nowhere'] = function (src) {
  const broken = [{ envNoSpreadsheet: true }, { envIdThrows: true }, { envId: '' }, { envId: null }, { envId: 12345 }, { digestThrows: true }];
  ['LIVE', 'TEST'].forEach(function (mode) {
    broken.forEach(function (b, i) {
      const W = mode === 'LIVE' ? live(src, b) : testWorld(src, b);
      assertRefusedBeforeLock(W, W.scan(), 'ENVIRONMENT_UNKNOWN', mode + ' broken ' + i);
    });
  });
  // a mode that is not TEST or LIVE is left to the wrapper's own refusal (mode off) and never reaches the environment
  const W = world(src, { enabled: 'ENABLED', mode: 'OFF', hook: HOOK, mention: MENTION });
  assert.equal(W.scan().outcome, 'OFF'); assertQuiet(W, 'mode OFF'); assert.deepEqual(W.envCalls, []);
  // the switch OFF never reaches the environment either
  const V = live(src, { enabled: 'DISABLED', env: 'NON_PRODUCTION' });
  assert.equal(V.scan().outcome, 'DISABLED'); assert.equal(V.ssCalls, 0); assert.deepEqual(V.envCalls, []);
};
S['wrong environment: TEST runs only on the approved Sandbox database towards the approved TEST Space; another database, a copied project or another destination is refused with zero send'] = function (src) {
  // positive control: approved database, approved Space
  const ok = testWorld(src);
  assert.equal(ok.scan().outcome, 'SEND_ACCEPTED', 'approved Sandbox database + approved TEST Space');
  // another non-Production database (for example a copied project bound to a copied spreadsheet)
  const W1 = testWorld(src, { envId: COPY_DB_ID });
  assertRefusedBeforeLock(W1, W1.scan(), 'TEST_DB_NOT_APPROVED', 'other non-Production database');
  // a standalone copy of the project has no bound spreadsheet
  const W2 = testWorld(src, { envNoSpreadsheet: true });
  assertRefusedBeforeLock(W2, W2.scan(), 'ENVIRONMENT_UNKNOWN', 'standalone copy');
  // the approvals are missing or not a 16-hex fingerprint: refused, whatever the database
  [{ testDbFp: undefined }, { testSpaceFp: undefined }, { testDbFp: '' }, { testDbFp: APPROVED_DB_FP.toUpperCase() }, { testDbFp: APPROVED_DB_FP.slice(0, 15) },
    { testDbFp: OTHER_DB_ID }, { testSpaceFp: SPACE }, { testSpaceFp: APPROVED_SPACE_FP + ' ' }].forEach(function (o, i) {
    const c = { enabled: 'ENABLED', mode: 'TEST', hook: HOOK, mention: MENTION, testDbFp: APPROVED_DB_FP, testSpaceFp: APPROVED_SPACE_FP };
    Object.keys(o).forEach(function (k) { if (o[k] === undefined) delete c[k]; else c[k] = o[k]; });
    const W = world(src, c);
    assertRefusedBeforeLock(W, W.scan(), 'TEST_APPROVAL_UNSET', 'approval ' + i);
  });
  // the TEST webhook points at another Space (for example the formal Space without an approved exception), or is missing / malformed
  [{ hook: OTHER_HOOK }, { hook: undefined }, { hook: 'not a webhook' }].forEach(function (o, i) {
    const c = { enabled: 'ENABLED', mode: 'TEST', mention: MENTION, testDbFp: APPROVED_DB_FP, testSpaceFp: APPROVED_SPACE_FP };
    if (o.hook !== undefined) c.hook = o.hook;
    const W = world(src, c);
    assertRefusedBeforeLock(W, W.scan(), 'TEST_DESTINATION_NOT_APPROVED', 'destination ' + i);
  });
  // the approved database fingerprint of a Sandbox does not open LIVE there
  const W3 = live(src, { env: 'NON_PRODUCTION', testDbFp: APPROVED_DB_FP, testSpaceFp: APPROVED_SPACE_FP });
  assertRefusedBeforeLock(W3, W3.scan(), 'LIVE_OUTSIDE_PRODUCTION', 'approved Sandbox in LIVE');
  // nothing of the approvals reaches the report line
  const W4 = testWorld(src, { envId: COPY_DB_ID });
  const line = oneLine(W4.run([]));
  assert.equal(line.reason, 'TEST_DB_NOT_APPROVED');
};
// R17-H2c (Owner approval 12.14.4): ONE TEST-labelled message to the formal Space, no TEST trigger
// there. The cooldown alone blocks a second send only for 3 hours; a run after that (manual, a
// stray trigger, the next 10:00 daily, a new pending plan) would send again. The send limit
// KM_CHAT_APPROVAL_TEST_SEND_LIMIT=ONE_SEND makes "at most one, ever" a property of the code: once
// the TEST state exists (a reservation was made, whatever its outcome), every later TEST run is
// refused before the lock with zero send.
S['formal Space one-message exception: with the send limit ONE_SEND exactly one TEST send ever; every later run sends 0, whatever the time or the pending set'] = function (src) {
  const W = testWorld(src, { testSendLimit: 'ONE_SEND' });
  const r1 = W.scan(T(0, 13));
  assert.equal(r1.outcome, 'SEND_ACCEPTED'); assert.equal(W.fetch.length, 1);
  assert.equal(W.scan(T(0, 13, 5)).httpCalls, 0, 'second run inside the cooldown sends 0');
  W.rows.push(planRow('P2', '2026-11-27 17:00:00'));
  [T(0, 17), T(1, 10, 5), T(1, 16), T(3, 10, 1)].forEach(function (at, i) {
    const before = W.lockCalls;
    const r = W.scan(at);
    assert.equal(r.outcome, 'WRONG_ENVIRONMENT', 'later run ' + i); assert.equal(r.reason, 'TEST_ONE_SEND_USED', 'later run ' + i);
    assert.equal(r.httpCalls, 0, 'later run ' + i); assert.equal(W.lockCalls, before, 'later run ' + i + ' is refused before the lock');
  });
  assert.equal(W.fetch.length, 1, 'exactly one message ever');
  // an unknown first outcome also uses the one send (no blind resend)
  const U = testWorld(src, { testSendLimit: 'ONE_SEND', serve: function () { throw new Error('Timeout'); } });
  assert.equal(U.scan(T(0, 13)).outcome, 'SEND_UNKNOWN');
  U.serve = OK;
  assert.equal(U.scan(T(1, 10, 5)).reason, 'TEST_ONE_SEND_USED'); assert.equal(U.fetch.length, 1);
  // a state already present before the first run blocks too
  const P = testWorld(src, { testSendLimit: 'ONE_SEND' });
  P.store.set('KM_CHATN_TEST_STATE', 'x');
  assertRefusedBeforeLock(P, P.scan(), 'TEST_ONE_SEND_USED', 'pre-existing state');
  // a malformed limit is refused (fail closed), zero send
  ['one_send', '1', 'ONE', 'ONE_SEND ', 'UNLIMITED'].forEach(function (v, i) {
    const M = testWorld(src, { testSendLimit: v });
    assertRefusedBeforeLock(M, M.scan(), 'TEST_APPROVAL_UNSET', 'limit ' + i);
  });
  // contrast: ordinary TEST (separate TEST Space, no limit) still sends the next daily after the cooldown
  const N = testWorld(src);
  N.scan(T(0, 13)); N.scan(T(1, 10, 5));
  assert.equal(N.fetch.length, 2, 'without the limit only the cooldown applies');
};
// R17-H2d (Owner CHAT-SCOPE-0, CODE-CHAT-1 / SET-CHAT-1): the Sandbox holds other pending plans that
// must never reach the formal Space. In TEST the plan rows are cut down, WHERE THEY ARE READ, to the
// one plan whose id fingerprint is KM_CHAT_APPROVAL_TEST_PLAN_FP; every decision branch of the core
// (new notice, cooldown, repeat, daily 10:00) then sees only that plan. Required in TEST; LIVE
// never reads it.
const REAL_IDS = ['SP-REAL-0042', 'SP-REAL-0043', 'SP-REAL-0044'];
const REAL_NOS = ['WSP-REAL-0042', 'WSP-REAL-0043', 'WSP-REAL-0044'];
function realRow(i, submitted, parent) { return [REAL_IDS[i], parent === undefined ? '' : parent, REAL_NOS[i], 'pending_approval', 2, submitted, '']; }
function bodies(W) { return W.fetch.map(function (f) { return JSON.parse(f.options.payload).text; }); }
function assertNoReal(W, label, extra) {
  const all = bodies(W).join(LF) + LF + W.logs.join(LF) + LF + JSON.stringify(extra || '');
  REAL_IDS.concat(REAL_NOS).forEach(function (w) { assert.equal(all.indexOf(w), -1, label + ': ' + w + ' never appears'); });
}
S['TEST plan scope: every TEST send path counts only the designated plan; other pending plans are neither counted nor listed'] = function (src) {
  // ordinary TEST (no send limit) so that every core branch can be reached in one world
  const W = testWorld(src, { rows: [realRow(0, '2026-11-26 09:00:00'), planRow('P1', '2026-11-27 08:00:00'), realRow(1, '2026-11-27 09:00:00', 'SP-REAL-0099')] });
  const r1 = W.scan(T(0, 13));                                        // new-plan notice
  assert.equal(r1.decision, 'SEND_NEW'); assert.equal(r1.pendingCount, 1); assert.equal(r1.newCount, 1);
  assert.equal(r1.childRows, 0, 'a non-designated child row is not even seen'); assert.equal(r1.duplicateRows, 0);
  assert.equal(W.fetch.length, 1);
  assert.ok(bodies(W)[0].indexOf('WSP-P1') !== -1, 'the designated plan is listed');
  assert.ok(bodies(W)[0].indexOf('1 Shipping Plan is waiting') !== -1, 'the count is the designated plan only');
  W.rows.push(realRow(2, '2026-11-27 13:02:00'));                     // a non-designated plan arrives
  const r2 = W.scan(T(0, 13, 5));                                     // cooldown branch
  assert.equal(r2.httpCalls, 0); assert.equal(r2.pendingCount, 1); assert.equal(r2.newCount, 0);
  const r3 = W.scan(T(0, 17));                                        // after the cooldown: repeat branch
  assert.equal(r3.decision, 'SKIP_NO_NEW', 'a non-designated new plan never makes a new notice'); assert.equal(r3.httpCalls, 0);
  const r4 = W.scan(T(1, 10, 5));                                     // daily 10:00 Taipei branch
  assert.equal(r4.decision, 'SEND_DAILY'); assert.equal(r4.pendingCount, 1); assert.equal(W.fetch.length, 2);
  assert.ok(bodies(W)[1].indexOf('Daily reminder: 1 Shipping Plan is') !== -1);
  const r5 = W.scan(T(1, 10, 15));                                    // daily already done
  assert.equal(r5.httpCalls, 0); assert.equal(r5.pendingCount, 1);
  assertNoReal(W, 'ordinary TEST', [r1, r2, r3, r4, r5]);
  // a first run at 10:05 Taipei with no state, with the one-send limit: the daily branch, still only the plan
  const D = testWorld(src, { testSendLimit: 'ONE_SEND', rows: [realRow(0, '2026-11-26 09:00:00'), planRow('P1', '2026-11-27 08:00:00'), realRow(1, '2026-11-27 09:00:00')] });
  const out = D.run([], T(1, 10, 5));
  assert.equal(out.report.decision, 'SEND_DAILY'); assert.equal(out.report.pendingCount, 1); assert.equal(D.fetch.length, 1);
  assert.equal(oneLine(out).pendingCount, '1');
  assertNoReal(D, 'daily first run', out);
  // the designated id is matched on its trimmed text, as the core reads it
  const P = testWorld(src, { rows: [[' P1 ', '', 'WSP-P1', 'pending_approval', 1, '2026-11-27 08:00:00', ''], realRow(0, '2026-11-26 09:00:00')] });
  assert.equal(P.scan(T(0, 13)).pendingCount, 1); assertNoReal(P, 'trimmed id');
  // a header without the plan id column (or with it twice) is not read as "nothing pending"
  [HEADER.concat(['shipping_plan_id']), HEADER.slice(1), HEADER.map(function (h) { return h === 'shipping_plan_id' ? 'shipping_plan_ids' : h; })].forEach(function (head, i) {
    const X = testWorld(src, { testSendLimit: 'ONE_SEND', rows: [planRow('P1', '2026-11-27 08:00:00').concat(['P1'])] });
    X.header = head;
    const r = X.scan(T(0, 13));
    assert.ok(r.outcome === 'PENDING_READ_FAILED' || r.outcome === 'PENDING_UNREADABLE', 'header ' + i + ': ' + r.outcome);
    assert.equal(r.httpCalls, 0, 'header ' + i); assert.equal(X.store.has('KM_CHATN_TEST_STATE'), false, 'header ' + i);
  });
};
S['TEST plan scope: a missing or malformed plan fingerprint is refused before the lock; zero HTTP, no state'] = function (src) {
  [[undefined, 'TEST_PLAN_SCOPE_UNSET'], ['', 'TEST_PLAN_SCOPE_UNSET'], [fp16('P1').toUpperCase(), 'TEST_PLAN_SCOPE_MALFORMED'],
    [fp16('P1').slice(0, 15), 'TEST_PLAN_SCOPE_MALFORMED'], ['P1', 'TEST_PLAN_SCOPE_MALFORMED'], [fp16('P1') + ' ', 'TEST_PLAN_SCOPE_MALFORMED'],
    [fp16('P1') + '0', 'TEST_PLAN_SCOPE_MALFORMED']].forEach(function (c, i) {
    [undefined, 'ONE_SEND'].forEach(function (lim) {
      const W = testWorld(src, { testPlanFp: c[0], testSendLimit: lim, rows: [planRow('P1', '2026-11-27 08:00:00'), realRow(0, '2026-11-26 09:00:00')] });
      if (c[0] === undefined) W.store.delete('KM_CHAT_APPROVAL_TEST_PLAN_FP');
      assertRefusedBeforeLock(W, W.scan(T(0, 13)), c[1], 'scope ' + i + ' limit ' + lim);
      assert.equal(W.store.has('KM_CHATN_TEST_STATE'), false, 'no state');
    });
  });
  const out = testWorld(src, { testPlanFp: 'x' }).run([], T(0, 13));
  assert.equal(oneLine(out).reason, 'TEST_PLAN_SCOPE_MALFORMED', 'the reason is a named code word on the line');
};
S['TEST plan scope: a designated plan that is not pending skips and leaves the one send unused'] = function (src) {
  const notPending = [
    ['P1', 'P1', 'WSP-P1', 'approved', 1, '2026-11-27 08:00:00', ''],
    ['P1', 'P1', 'WSP-P1', 'pending_approval', 1, '2026-11-27 08:00:00', '2026-11-27 09:00:00'],
    ['P1', 'P9', 'WSP-P1', 'pending_approval', 1, '2026-11-27 08:00:00', '']
  ];
  notPending.forEach(function (row, i) {
    const W = testWorld(src, { testSendLimit: 'ONE_SEND', rows: [row, realRow(0, '2026-11-26 09:00:00'), realRow(1, '2026-11-27 09:00:00')] });
    const r = W.scan(T(0, 13));
    assert.equal(r.decision, 'SKIP_NOTHING_PENDING', 'case ' + i); assert.equal(r.httpCalls, 0, 'case ' + i); assert.equal(r.pendingCount, 0, 'case ' + i);
    assert.equal(W.store.has('KM_CHATN_TEST_STATE'), false, 'case ' + i + ': the one send is not used');
    assert.deepEqual(W.sets, [], 'case ' + i + ': nothing written');
    // the same plan becomes pending later: the one send is still there, and it lists only the plan
    W.rows[0] = planRow('P1', '2026-11-27 14:00:00');
    const r2 = W.scan(T(0, 14, 10));
    assert.equal(r2.outcome, 'SEND_ACCEPTED', 'case ' + i); assert.equal(r2.pendingCount, 1); assert.equal(W.fetch.length, 1);
    assertNoReal(W, 'case ' + i, [r, r2]);
  });
  // a fingerprint that matches no row at all: the same SKIP, nothing used
  const Z = testWorld(src, { testSendLimit: 'ONE_SEND', testPlanFp: fp16('NO-SUCH-PLAN'), rows: [realRow(0, '2026-11-26 09:00:00')] });
  const rz = Z.scan(T(0, 13));
  assert.equal(rz.decision, 'SKIP_NOTHING_PENDING'); assert.equal(Z.fetch.length, 0); assert.equal(Z.store.has('KM_CHATN_TEST_STATE'), false);
};
S['TEST plan scope: after a used send, changing or removing the plan fingerprint never resends'] = function (src) {
  const rows = [planRow('P1', '2026-11-27 08:00:00'), realRow(0, '2026-11-26 09:00:00'), planRow('P2', '2026-11-27 12:00:00')];
  // the reservation is stored before the HTTP call
  let stateAtFetch = null;
  const W = testWorld(src, { testSendLimit: 'ONE_SEND', rows: rows, serve: function (u, o, n) { stateAtFetch = W.store.get('KM_CHATN_TEST_STATE') || null; return OK(u, o, n); } });
  assert.equal(W.scan(T(0, 13)).outcome, 'SEND_ACCEPTED');
  assert.ok(typeof stateAtFetch === 'string' && stateAtFetch.length > 0, 'the TEST state exists when the one HTTP call is made');
  const st = W.store.get('KM_CHATN_TEST_STATE');
  [fp16('P2'), fp16(REAL_IDS[0]), '', 'malformed', null].forEach(function (v, i) {
    [T(0, 13, 5), T(0, 17), T(1, 10, 5)].forEach(function (at) {
      if (v === null) W.store.delete('KM_CHAT_APPROVAL_TEST_PLAN_FP'); else W.store.set('KM_CHAT_APPROVAL_TEST_PLAN_FP', v);
      const before = W.lockCalls;
      const r = W.scan(at);
      assert.equal(r.httpCalls, 0, 'scope change ' + i); assert.equal(r.reason, 'TEST_ONE_SEND_USED', 'scope change ' + i);
      assert.equal(W.lockCalls, before, 'scope change ' + i + ': refused before the lock');
      assert.equal(W.store.get('KM_CHATN_TEST_STATE'), st, 'scope change ' + i + ': the state is untouched');
    });
  });
  assert.equal(W.fetch.length, 1, 'one message ever');
  // an unknown outcome is never resent, whatever the scope becomes afterwards
  const U = testWorld(src, { testSendLimit: 'ONE_SEND', rows: rows, serve: function () { throw new Error('Timeout'); } });
  assert.equal(U.scan(T(0, 13)).outcome, 'SEND_UNKNOWN');
  U.serve = OK;
  U.store.set('KM_CHAT_APPROVAL_TEST_PLAN_FP', fp16('P2'));
  assert.equal(U.scan(T(1, 10, 5)).httpCalls, 0); assert.equal(U.fetch.length, 1);
  assertNoReal(U, 'unknown');
};
S['TEST plan scope: a mode that changes after the environment check stops the scan before the lock'] = function (src) {
  // the environment check saw no mode (or LIVE), the wrapper then reads TEST: the TEST approvals and
  // the plan scope were never checked, so the scan must not go on
  [[null, 'TEST'], ['OFF', 'TEST'], ['TEST', 'LIVE']].forEach(function (seq, i) {
    const W = testWorld(src, { testSendLimit: 'ONE_SEND', modeSeq: seq.slice(), rows: [planRow('P1', '2026-11-27 08:00:00'), realRow(0, '2026-11-26 09:00:00')] });
    W.store.set('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL', OTHER_HOOK); W.store.set('KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID', MENTION);
    const r = W.scan(T(0, 13));
    assert.equal(r.httpCalls, 0, 'sequence ' + i); assert.equal(W.fetch.length, 0, 'sequence ' + i);
    assert.equal(W.lockCalls, 0, 'sequence ' + i + ': no lock'); assert.deepEqual(W.sets, [], 'sequence ' + i + ': no state');
    // R17-H2d review nit 4: the cause is named on the answer and the report line
    assert.equal(r.outcome, 'CONFIG_UNREADABLE', 'sequence ' + i); assert.equal(r.reason, 'MODE_CHANGED', 'sequence ' + i);
  });
  const L = testWorld(src, { modeSeq: [null, 'TEST'] });
  const line = oneLine(L.run([], T(0, 13)));
  assert.equal(line.outcome, 'CONFIG_UNREADABLE'); assert.equal(line.reason, 'MODE_CHANGED'); assert.equal(line.httpCalls, '0');
};
// R17-H2d review nit 1: defence in depth. Even if the TEST gate were bypassed (simulated here by
// removing the scope check from the source), the sheet adapter refuses a TEST read without a scope.
S['TEST plan scope: defence in depth - with the TEST scope check bypassed, the sheet adapter still refuses TEST rows'] = function (src) {
  const anchor = 'return testPlanScopeRefusal(store, scope);';
  assert.equal(src.split(anchor).length, 2, 'the scope check is where this scenario expects it');
  const bypassed = src.split(anchor).join('return null;');
  const W = testWorld(bypassed, { testPlanFp: undefined, testSendLimit: 'ONE_SEND', rows: [planRow('P1', '2026-11-27 08:00:00'), realRow(0, '2026-11-26 09:00:00')] });
  const r = W.scan(T(0, 13));
  assert.equal(r.outcome, 'PENDING_READ_FAILED'); assert.equal(r.httpCalls, 0); assert.equal(W.fetch.length, 0);
  assert.equal(W.store.has('KM_CHATN_TEST_STATE'), false, 'no state'); assert.deepEqual(W.sets, []);
};
// R17-H2d review nit 2: ONE_SEND inside the lock. Run B completes between run A's pre-lock checks
// (which passed: no state yet) and A's lock. B's state is from 4 h earlier and the designated plan
// has been resubmitted, so the cooldown rules alone would let A send a second message.
S['TEST plan scope: ONE_SEND is re-checked inside the lock; two runs whose pre-lock checks both pass give exactly one HTTP'] = function (src) {
  const W = testWorld(src, { testSendLimit: 'ONE_SEND', rows: [planRow('P1', '2026-11-27 08:00:00'), realRow(0, '2026-11-26 09:00:00')],
    beforeLock: function (w) {
      const at = w.now;
      const b = w.scan(at - 4 * HOUR);
      assert.equal(b.outcome, 'SEND_ACCEPTED', 'run B sends the one message');
      w.rows[0] = ['P1', 'P1', 'WSP-P1', 'pending_approval', 2, '2026-11-27 12:30:00', ''];
      w.now = at;
    } });
  const r = W.scan(T(0, 13));
  assert.equal(W.fetch.length, 1, 'exactly one HTTP call across both runs');
  assert.equal(r.httpCalls, 0); assert.equal(r.outcome, 'WRONG_ENVIRONMENT'); assert.equal(r.reason, 'TEST_ONE_SEND_USED');
  // ordinary TEST (no limit) is unchanged: there the cooldown rules alone decide
  const N = testWorld(src, { rows: [planRow('P1', '2026-11-27 08:00:00')],
    beforeLock: function (w) { const at = w.now; w.scan(at - 4 * HOUR); w.rows[0] = ['P1', 'P1', 'WSP-P1', 'pending_approval', 2, '2026-11-27 12:30:00', '']; w.now = at; } });
  assert.equal(N.scan(T(0, 13)).outcome, 'SEND_ACCEPTED'); assert.equal(N.fetch.length, 2);
};
// R17-H2d review nits 3 and 5: a numeric plan id is matched as String(n), the core's own reading;
// each distinct id is hashed once per run.
S['TEST plan scope: a numeric plan id matches as its text; each distinct id is hashed once per run'] = function (src) {
  const W = testWorld(src, { testPlanFp: fp16('12345'), rows: [[12345, '', 'WSP-12345', 'pending_approval', 1, '2026-11-27 08:00:00', ''], realRow(0, '2026-11-26 09:00:00')] });
  const r = W.scan(T(0, 13));
  assert.equal(r.outcome, 'SEND_ACCEPTED'); assert.equal(r.pendingCount, 1); assertNoReal(W, 'numeric id');
  const rows = [planRow('P1', '2026-11-27 08:00:00')];
  for (let k = 0; k < 5; k++) rows.push(realRow(0, '2026-11-26 09:00:00'));
  rows.push(realRow(1, '2026-11-26 10:00:00'));
  const C = testWorld(src, { rows: rows });
  C.scan(T(0, 13));
  const digests = C.envCalls.filter(function (x) { return x === 'computeDigest'; }).length;
  assert.equal(digests, 2 + 3, 'database + Space + one per distinct plan id (P1 and two others)');
};
S['TEST plan scope: LIVE ignores the key; LIVE output is identical with and without it'] = function (src) {
  const rows = [planRow('P1', '2026-11-27 08:00:00'), realRow(0, '2026-11-26 09:00:00')];
  function trace(withKey, at) {
    const W = live(src, { rows: rows.map(function (r) { return r.slice(); }) });
    if (withKey) { W.store.set('KM_CHAT_APPROVAL_TEST_PLAN_FP', fp16('P1')); W.store.set('KM_CHAT_APPROVAL_TEST_SEND_LIMIT', 'ONE_SEND'); }
    const a = W.run([], at), b = W.run([], at + 5 * MIN);
    W.rows.push(planRow('P3', '2026-11-28 09:30:00'));
    const c = W.run([], T(1, 10, 5));
    return {
      reports: [a.report, b.report, c.report],
      lines: [a, b, c].map(function (o) { return o.lines.map(function (l) { return l.replace(/ at=[^ ]+/, ' at=T'); }); }),
      bodies: bodies(W), sets: W.sets, gets: W.gets, state: W.store.get('KM_CHATN_LIVE_STATE'), locks: W.lockCalls, sheet: W.sheetCalls, env: W.envCalls
    };
  }
  [T(0, 13), T(0, 10, 5)].forEach(function (at) {
    const without = trace(false, at), withKey = trace(true, at);
    assert.deepEqual(withKey, without, 'LIVE is identical with and without the TEST plan key');
    assert.equal(without.gets.indexOf('KM_CHAT_APPROVAL_TEST_PLAN_FP'), -1, 'LIVE never reads the key');
    assert.equal(typeof without.bodies[0], 'string', 'LIVE sends');
    assert.ok(without.bodies[0].indexOf('WSP-REAL-0042') !== -1, 'LIVE still counts every pending plan');
  });
};
S['wrong environment: the Production fingerprint in the notifier is the one in the public router profile'] = function (src) {
  const m = /var PRODUCTION_DB_FP = '([0-9a-f]{16})';/.exec(src);
  assert.ok(m, 'the native source declares PRODUCTION_DB_FP as 16 lower-case hex');
  assert.equal(m[1], PROD_FP, 'equal to 01_router.gs RTR_PRODUCTION_PROFILE_.db_fp');
};

S['accepted: one fetch with the safe options; only the state key is written; the report says accepted, not read'] = function (src) {
  const W = live(src);
  const r = W.scan(T(0, 13));
  assert.equal(r.layer, 'NATIVE'); assert.equal(r.enabled, true);
  assert.equal(r.outcome, 'SEND_ACCEPTED'); assert.equal(r.delivery, 'ACCEPTED'); assert.equal(r.httpCalls, 1); assert.equal(r.httpStatus, 200);
  assert.equal(r.outcomeWrite, 'STORED');
  assert.equal(W.fetch.length, 1, 'exactly one fetch');
  const o = W.fetch[0].options;
  assert.equal(W.fetch[0].url, HOOK);
  assert.equal(o.method, 'post'); assert.equal(o.followRedirects, false); assert.equal(o.muteHttpExceptions, true);
  assert.equal(o.contentType.indexOf('application/json'), 0); assert.notEqual(o.validateHttpsCertificates, false);
  const text = JSON.parse(o.payload).text;
  assert.equal(typeof text, 'string'); assert.ok(text.indexOf('WSP-P1') !== -1, 'the fixed message lists the plan number');
  W.sets.forEach(function (k) { assert.equal(k, 'KM_CHATN_LIVE_STATE', 'only the state key is written'); });
  assert.ok(W.sets.length >= 2, 'reservation and outcome were written');
  assert.equal(W.state().o, 'OK');
  assert.equal(W.held, null, 'the lock is released');
  assert.deepEqual(W.sheetCalls, ['getActiveSpreadsheet', 'getSheetByName:shipping_plans', 'getDataRange', 'getValues'], 'read only');
};

S['policy through the native layer: 3-hour cooldown from the reservation, daily 10:00 Taipei reminder, skipped by cooldown and not made up'] = function (src) {
  const W = live(src);
  assert.equal(W.scan(T(0, 13)).delivery, 'ACCEPTED');
  W.rows.push(planRow('P2', '2026-11-27 13:30:00'));
  assert.equal(W.scan(T(0, 14)).httpCalls, 0, 'a new plan inside the cooldown waits');
  assert.equal(W.scan(T(0, 15, 59)).httpCalls, 0, 'still inside 3 hours');
  assert.equal(W.scan(T(0, 16, 1)).httpCalls, 1, 'after 3 hours the waiting plan is sent');
  assert.equal(W.scan(T(1, 9)).httpCalls, 0, 'nothing new, outside the daily window');
  assert.equal(W.scan(T(1, 10, 5)).httpCalls, 1, 'daily reminder at 10:00 Taipei');
  assert.equal(W.scan(T(1, 10, 15)).httpCalls, 0, 'the daily reminder is sent once');
  assert.equal(W.fetch.length, 3);
  // a daily window inside a cooldown is skipped and never made up later that day
  const V = live(src, { rows: [planRow('P1', '2026-11-27 07:00:00')] });
  assert.equal(V.scan(T(1, 8)).httpCalls, 1, 'first notice at 08:00');
  assert.equal(V.scan(T(1, 10, 30)).httpCalls, 0, 'daily window inside the cooldown: skipped');
  assert.equal(V.scan(T(1, 11, 30)).httpCalls, 0, 'cooldown over but the window passed: not made up');
  assert.equal(V.scan(T(1, 23)).httpCalls, 0, 'not made up later the same day');
  assert.equal(V.scan(T(2, 10, 10)).httpCalls, 1, 'next daily window');
  assert.equal(V.fetch.length, 2);
};

S['outcome classes: each answer ends in its class, one fetch each, and nothing is re-sent inside the cooldown'] = function (src) {
  const table = [
    [OK, 'ACCEPTED', 'HTTP_2XX', 'OK'],
    [function () { return response(200, 'ok ' + LEAK_BODY); }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK'],
    [function () { return response(400, errText(400)); }, 'REJECTED', 'HTTP_4XX', 'REJ'],
    [function () { return response(403, errText(403)); }, 'REJECTED', 'HTTP_4XX', 'REJ'],
    [function () { return response(429, errText(429)); }, 'RATE_LIMITED', 'HTTP_429', 'RL'],
    [function () { return response(500, errText(500)); }, 'UNKNOWN', 'HTTP_5XX', 'UNK'],
    [function () { return response(503, errText(503)); }, 'UNKNOWN', 'HTTP_5XX', 'UNK']
  ];
  table.forEach(function (c, i) {
    const W = live(src, { serve: c[0] });
    const r = W.scan(T(0, 13));
    assert.equal(W.fetch.length, 1, 'case ' + i); assert.equal(r.httpCalls, 1);
    assert.equal(r.delivery, c[1], 'case ' + i); assert.equal(r.deliveryDetail, c[2], 'case ' + i);
    assert.equal(r.outcome, 'SEND_' + c[1]); assert.equal(W.state().o, c[3], 'case ' + i);
    assert.equal(r.outcomeWrite, 'STORED', 'case ' + i);
    W.scan(T(0, 13, 20));
    assert.equal(W.fetch.length, 1, 'case ' + i + ': not sent again inside the cooldown');
  });
};

S['redirects: refused; a 3xx is never followed, never accepted, and ends UNKNOWN'] = function (src) {
  [301, 302, 303, 307, 308].forEach(function (code) {
    const W = live(src, {
      serve: function (u, o) {
        if (o.followRedirects === false) return response(code, '<html>' + LEAK_BODY + '</html>');
        return response(200, okText(0));
      }
    });
    const r = W.scan(T(0, 13));
    assert.equal(W.fetch.length, 1, code + ': one call, no second call to a target');
    assert.equal(W.fetch[0].options.followRedirects, false);
    assert.equal(r.delivery, 'UNKNOWN', code); assert.equal(r.deliveryDetail, 'HTTP_OTHER', code); assert.equal(r.httpStatus, code);
    assert.equal(W.state().o, 'UNK', code + ': counted as told, never as accepted');
  });
};

S['exceptions: a fetch that throws is UNKNOWN (timeout or not), one call, and the error text goes nowhere'] = function (src) {
  const W1 = live(src, { serve: function () { const e = new Error(LEAK_EXC + ' ' + HOOK); e.url = HOOK; throw e; } });
  const r1 = W1.scan(T(0, 13));
  assert.equal(r1.delivery, 'UNKNOWN'); assert.equal(r1.deliveryDetail, 'EXCEPTION'); assert.equal(W1.fetch.length, 1);
  assert.equal(W1.state().o, 'UNK');
  ['Timeout: ' + HOOK, 'Request timed out ' + LEAK_EXC, 'Address unavailable: timeout ' + HOOK].forEach(function (msg, i) {
    const W = live(src, { serve: function () { throw new Error(msg); } });
    const r = W.scan(T(0, 13));
    assert.equal(r.deliveryDetail, 'TIMEOUT', 'timeout ' + i); assert.equal(r.delivery, 'UNKNOWN'); assert.equal(W.state().o, 'UNK');
    assert.equal(W.fetch.length, 1);
  });
  const W3 = live(src, { serve: function () { throw LEAK_EXC + HOOK; } });     // a thrown string
  assert.equal(W3.scan(T(0, 13)).deliveryDetail, 'EXCEPTION');
  // what the native fetch throws upward is a code word only (seen directly, before the HTTP adapter)
  const W4 = live(src, { serve: function () { const e = new Error('timed out ' + LEAK_EXC + HOOK); throw e; } });
  const seen = [];
  W4.ctx.__seen = seen;
  const probeHttp = vm.runInContext('({ create: function (fetchFn) { return { post: function (u, b) { try { fetchFn(u, { method: "post", contentType: "application/json; charset=UTF-8", payload: b, followRedirects: false, muteHttpExceptions: true, validateHttpsCertificates: true }); } catch (e) { __seen.push(e); } throw new Error("x"); } }; } })', W4.ctx);
  W4.scanWith({ core: vm.runInContext('KMChatApprovalCooldown', W4.ctx), wrapper: vm.runInContext('KMChatApprovalWrapper', W4.ctx), http: probeHttp });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].message, 'FETCH_TIMEOUT'); assert.equal(seen[0].kmTimeout, true);
  assert.deepEqual(Object.keys(seen[0]).sort(), ['kmCode', 'kmTimeout', 'name']);
  assert.equal(seen[0].cause, undefined);
  assertClean(seen[0], 'native fetch error');
};

S['lock: busy or failing stops the scan before the sheet, with zero fetch and zero writes'] = function (src) {
  const W = live(src);
  W.held = 'another execution';
  const r = W.scan(T(0, 13));
  assert.equal(r.outcome, 'LOCK_BUSY'); assertQuiet(W, 'busy'); assert.deepEqual(W.sheetCalls, []);
  const V = live(src, { tryLockThrows: true });
  const r2 = V.scan(T(0, 13));
  assert.equal(r2.outcome, 'LOCK_ERROR'); assertQuiet(V, 'lock error'); assert.deepEqual(V.sheetCalls, []);
};

S['not sent keeps the cooldown: a lock release that is not confirmed means no fetch, the reservation settles NOT_SENT'] = function (src) {
  const W = live(src);
  W.lies = 1;                    // the first release happens but hasLock still answers true once
  const r = W.scan(T(0, 13));
  assert.equal(r.outcome, 'LOCK_RELEASE_FAILED'); assert.equal(r.lockReleaseFailed, true);
  assert.equal(W.fetch.length, 0, 'no fetch after an unconfirmed release');
  assert.equal(r.reservation, 'SETTLED_NOT_SENT');
  assert.equal(W.scan(T(0, 14)).httpCalls, 0, 'NOT_SENT does not lift the cooldown');
  assert.equal(W.scan(T(0, 16, 1)).httpCalls, 1, 'after 3 hours from the reservation it is sent');
};

S['sheet: read only; a missing sheet or a failing read is its own answer, never "nothing pending", zero fetch'] = function (src) {
  const W = live(src, { noSheet: true });
  const r = W.scan(T(0, 13));
  assert.equal(r.outcome, 'PENDING_READ_FAILED'); assert.equal(W.fetch.length, 0);
  W.sheetCalls.forEach(function (c) { assert.equal(c.indexOf('UNEXPECTED'), -1); });
  const V = live(src);
  V.rows = [['P1']];
  V.scan(T(0, 13));
  assert.ok(V.sheetCalls.every(function (c) { return ['getActiveSpreadsheet', 'getSheetByName:shipping_plans', 'getDataRange', 'getValues'].indexOf(c) !== -1; }), 'no other sheet method is touched');
};

S['worker id: from the uuid, 24 characters; an unusable uuid stops before the lock with zero fetch'] = function (src) {
  ['', '----', 'zz zz', null].forEach(function (u, i) {
    const W = live(src, { uuid: function () { return u; } });
    const r = W.scan(T(0, 13));
    assert.equal(r.outcome, 'WORKER_ID_UNAVAILABLE', 'uuid ' + i); assertQuiet(W, 'uuid ' + i); assert.equal(W.lockCalls, 0);
  });
  const V = live(src, { uuid: function () { throw new Error(LEAK_EXC); } });
  assert.equal(V.scan(T(0, 13)).outcome, 'WORKER_ID_UNAVAILABLE');
  const OKW = live(src);
  OKW.ctx.__ids = [];
  const probe = vm.runInContext('({ webhookSpace: function () { return "x"; }, runScan: function (core, ad) { __ids.push(ad.newWorkerId()); __ids.push(ad.newWorkerId()); return { outcome: "PROBE" }; } })', OKW.ctx);
  OKW.scanWith({ core: {}, wrapper: probe, http: vm.runInContext('KMChatApprovalHttpAdapter', OKW.ctx) });
  const ids = Array.from(OKW.ctx.__ids);
  assert.equal(ids.length, 2); assert.notEqual(ids[0], ids[1], 'a new id per call');
  ids.forEach(function (id) { assert.ok(/^[0-9A-Za-z]{24}$/.test(id), '24 characters of [0-9A-Za-z]'); });
  assert.equal(OKW.uuids, 2);
};

S['guards: only the state keys can be written, and the fetch refuses unsafe options with zero service calls'] = function (src) {
  // a stand-in wrapper that tries to overwrite the switch, the mode and the webhook
  const W = live(src);
  W.ctx.__tries = [];
  const evil = vm.runInContext('({ webhookSpace: function () { return "x"; }, runScan: function (core, ad) { ["KM_CHAT_APPROVAL_ENABLED", "KM_CHAT_APPROVAL_MODE", "KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL", "KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID", "OTHER", "KM_CHATN_TEST_SLOTS"].forEach(function (k) { try { ad.props.setProperty(k, "OVERWRITTEN"); __tries.push("WROTE:" + k); } catch (e) { __tries.push(e.message); } }); try { ad.props.setProperty("KM_CHATN_TEST_STATE", "s"); __tries.push("WROTE_STATE"); } catch (e2) { __tries.push(e2.message); } return { outcome: "PROBE" }; } })', W.ctx);
  W.scanWith({ core: {}, wrapper: evil, http: vm.runInContext('KMChatApprovalHttpAdapter', W.ctx) });
  // REV11: the TEST slot ledger is this layer's own write, never reachable through the wrapper's setProperty
  assert.deepEqual(Array.from(W.ctx.__tries), ['PROPERTY_WRITE_REFUSED', 'PROPERTY_WRITE_REFUSED', 'PROPERTY_WRITE_REFUSED', 'PROPERTY_WRITE_REFUSED', 'PROPERTY_WRITE_REFUSED', 'PROPERTY_WRITE_REFUSED', 'WROTE_STATE']);
  assert.equal(W.store.has('KM_CHATN_TEST_SLOTS'), false);
  assert.equal(W.store.get('KM_CHAT_APPROVAL_ENABLED'), 'ENABLED'); assert.equal(W.store.get('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL'), HOOK);
  // a stand-in HTTP adapter that asks the native fetch for unsafe options
  const bad = [
    { method: 'post', contentType: 'application/json', payload: '{}', followRedirects: true, muteHttpExceptions: true },
    { method: 'post', contentType: 'application/json', payload: '{}', muteHttpExceptions: true },
    { method: 'post', contentType: 'application/json', payload: '{}', followRedirects: false, muteHttpExceptions: false },
    { method: 'post', contentType: 'application/json', payload: '{}', followRedirects: false, muteHttpExceptions: true, validateHttpsCertificates: false },
    { method: 'get', contentType: 'application/json', payload: '{}', followRedirects: false, muteHttpExceptions: true },
    { method: 'post', contentType: 'text/plain', payload: '{}', followRedirects: false, muteHttpExceptions: true },
    null
  ];
  bad.forEach(function (opt, i) {
    const V = live(src);
    V.ctx.__opt = opt; V.ctx.__seen = [];
    const probe = vm.runInContext('({ create: function (fetchFn) { return { post: function (u) { try { fetchFn(u, __opt); __seen.push("CALLED"); } catch (e) { __seen.push(e.message); } return { status: 0, body: "" }; } }; } })', V.ctx);
    V.scanWith({ core: vm.runInContext('KMChatApprovalCooldown', V.ctx), wrapper: vm.runInContext('KMChatApprovalWrapper', V.ctx), http: probe });
    assert.deepEqual(Array.from(V.ctx.__seen), ['FETCH_OPTIONS_REFUSED'], 'options ' + i);
    assert.equal(V.fetch.length, 0, 'options ' + i + ': the service is not called');
  });
};

S['redaction: a report holds code words only; anything else from the wrapper is replaced, and nothing is logged'] = function (src) {
  const W = live(src);
  const leaky = vm.runInContext('({ webhookSpace: function () { return "x"; }, runScan: function () { return { outcome: "SEND_ACCEPTED", reason: ' + JSON.stringify(HOOK) + ', decision: ' + JSON.stringify(MENTION + ' ' + LEAK_BODY) + ', mode: "LIVE", httpCalls: 1, health: { t: ' + JSON.stringify(TOKEN) + ' }, extra: ' + JSON.stringify(KEY) + ' }; } })', W.ctx);
  const r = W.scanWith({ core: {}, wrapper: leaky, http: vm.runInContext('KMChatApprovalHttpAdapter', W.ctx) });
  assertClean(r, 'leaky wrapper report');
  assert.equal(r.reason, 'REDACTED'); assert.equal(r.decision, 'REDACTED'); assert.equal(r.health, 'REDACTED');
  assert.equal(r.outcome, 'SEND_ACCEPTED'); assert.equal(r.mode, 'LIVE'); assert.equal(r.extra, undefined);
  // a wrapper that throws a secret is an internal error, clean
  const thrower = vm.runInContext('({ webhookSpace: function () { return "x"; }, runScan: function () { throw new Error(' + JSON.stringify(HOOK + LEAK_EXC) + '); } })', W.ctx);
  const r2 = W.scanWith({ core: {}, wrapper: thrower, http: vm.runInContext('KMChatApprovalHttpAdapter', W.ctx) });
  assert.equal(r2.outcome, 'INTERNAL_ERROR'); assertClean(r2, 'thrower');
  assertNoLogs(W);
  // every real path: secrets planted in the webhook, mention, response body and exception text never appear
  [OK, function () { return response(400, errText(400)); }, function () { throw new Error(LEAK_EXC + HOOK); }].forEach(function (serve, i) {
    const V = live(src, { serve: serve });
    const rv = V.scan(T(0, 13));
    assertClean(rv, 'path ' + i); assertNoLogs(V);
    Object.keys(rv).forEach(function (k) { const v = rv[k]; assert.ok(typeof v !== 'string' || /^[A-Z0-9_]{0,64}$/.test(v), 'path ' + i + ' field ' + k); });
  });
};

// ------------------------------------------------------------------ R11: manual entry and report line

function codesOf(W) {
  const c = vm.runInContext('KMChatApprovalNative.CODES', W.ctx);
  assert.ok(c && typeof c.length === 'number' && c.length > 0, 'the candidate exposes its fixed code-word list');
  return Array.from(c);
}

S['manual entry: one public no-parameter function; it only delegates to the scan, ignores every argument, and writes one fixed report line'] = function (src) {
  const W0 = world(src, {});
  assert.equal(vm.runInContext('typeof kmChatApprovalReminderRun', W0.ctx), 'function', 'the public entry exists');
  assert.equal(vm.runInContext('kmChatApprovalReminderRun.length', W0.ctx), 0, 'it declares no parameter');
  const codes = codesOf(W0);
  // Arguments a caller could pass: none, a trigger-like event, crafted overrides, services that
  // claim every property is ENABLED, and bare strings. None of them may change anything.
  function crafted(ctx) {
    return [
      [],
      [{ authMode: 'FULL', triggerUid: TOKEN, year: 2026 }],
      [{ enabled: 'ENABLED', mode: 'LIVE', force: true, ignoreCooldown: true, webhook: HOOK, mention: MENTION }],
      [vm.runInContext('({ svc: { PropertiesService: { getScriptProperties: function () { return { getProperty: function () { return "ENABLED"; }, setProperty: function () {} }; } } }, mods: null })', ctx)],
      [HOOK, MENTION, 'ENABLED', 'LIVE']
    ];
  }
  // OFF: only the switch is read; zero lock, sheet, id, fetch and writes; one DISABLED line.
  for (let i = 0; i < 5; i++) {
    const W = world(src, { enabled: 'DISABLED', mode: 'LIVE', hook: HOOK, mention: MENTION });
    const out = W.run(crafted(W.ctx)[i]);
    assert.equal(out.report.outcome, 'DISABLED', 'args ' + i); assert.equal(out.report.reason, 'MASTER_SWITCH_OFF', 'args ' + i);
    assert.equal(out.report.httpCalls, 0, 'args ' + i);
    assert.deepEqual(W.gets, ['KM_CHAT_APPROVAL_ENABLED'], 'args ' + i + ': OFF reads the switch and nothing else');
    assert.equal(W.lockCalls, 0, 'args ' + i); assert.deepEqual(W.sheetCalls, [], 'args ' + i); assert.equal(W.uuids, 0, 'args ' + i);
    assertQuiet(W, 'args ' + i);
    const L = oneLine(out, codes);
    assert.equal(L.outcome, 'DISABLED'); assert.equal(L.reason, 'MASTER_SWITCH_OFF'); assert.equal(L.enabled, '0');
    assert.equal(L.httpCalls, '0'); assert.equal(L.layer, 'NATIVE');
    // hand-calculated: W.now = 2026-11-27 13:00 Taipei = 05:00:00 UTC
    assert.equal(L.at, '2026-11-27T05:00:00Z');
  }
  // ON: the run is the scan. One send; a second run (with "force" arguments) inside the cooldown sends nothing.
  const V = live(src);
  const a = V.run(crafted(V.ctx)[2], T(0, 13));
  assert.equal(a.report.outcome, 'SEND_ACCEPTED'); assert.equal(V.fetch.length, 1);
  const La = oneLine(a, codes);
  assert.equal(La.outcome, 'SEND_ACCEPTED'); assert.equal(La.decision, 'SEND_NEW'); assert.equal(La.delivery, 'ACCEPTED');
  assert.equal(La.httpCalls, '1'); assert.equal(La.httpStatus, '200'); assert.equal(La.mode, 'LIVE'); assert.equal(La.enabled, '1');
  assert.equal(La.reservation, 'STORED'); assert.equal(La.outcomeWrite, 'STORED'); assert.equal(La.pendingCount, '1'); assert.equal(La.newCount, '1');
  const b = V.run(crafted(V.ctx)[3], T(0, 13, 30));
  assert.equal(V.fetch.length, 1, 'a crafted argument does not lift the cooldown');
  const Lb = oneLine(b, codes);
  assert.equal(Lb.httpCalls, '0'); assert.equal(Lb.decision, 'SKIP_NO_NEW');
  assert.equal(Lb.at, '2026-11-27T05:30:00Z');
  // the run answer equals the silent scan's answer on an identical world
  const X = live(src), Y = live(src);
  assert.deepEqual(X.run([{ force: true }], T(0, 13)).report, Y.scan(T(0, 13)));
  assert.equal(X.fetch.length, 1); assert.equal(Y.fetch.length, 1);
  // a missing sibling file is also a plain answer, with one line
  const Z = world(src, { enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, siblings: false });
  const Lz = oneLine(Z.run([]), codes);
  assert.equal(Lz.outcome, 'NOT_CONFIGURED'); assert.equal(Lz.reason, 'CANDIDATE_FILES_MISSING'); assertQuiet(Z, 'no siblings');
};

S['report line: fixed code words and bounded counts only; secrets planted in every field, error, response and property never leak'] = function (src) {
  const W = live(src);
  assert.equal(vm.runInContext('typeof KMChatApprovalNative.reportLine', W.ctx), 'function', 'the line builder exists');
  const codes = codesOf(W);
  SECRETS.forEach(function (s) { codes.forEach(function (c) { assert.equal(c.indexOf(s), -1, 'code word list holds no secret'); }); });
  // 1. a stand-in wrapper whose report carries a secret in EVERY field (wrong types too)
  const evil = {
    mode: 'LIVE' + TOKEN, outcome: TOKEN, reason: HOOK, decision: MENTION, delivery: EMAIL, deliveryDetail: LEAK_EXC,
    stateWrite: LEAK_BODY, reservation: KEY, outcomeWrite: SPACE, health: { t: TOKEN }, degraded: { reason: TOKEN, capacity: 987654321 },
    lockReleaseFailed: TOKEN, httpCalls: TOKEN, httpStatus: 100000000077, pendingCount: 987654321, newCount: -1,
    childRows: 1.5, invalidRows: Number(MENTION.slice(0, 15)), duplicateRows: 'OK ' + TOKEN, extra: TOKEN, layer: TOKEN, enabled: TOKEN
  };
  W.ctx.__evil = evil;
  const leaky = vm.runInContext('({ webhookSpace: function () { return "x"; }, runScan: function () { return JSON.parse(JSON.stringify(__evil)); } })', W.ctx);
  const r = W.scanWith({ core: {}, wrapper: leaky, http: vm.runInContext('KMChatApprovalHttpAdapter', W.ctx) });
  assertClean(r, 'evil report');
  ['mode', 'outcome', 'reason', 'decision', 'delivery', 'deliveryDetail', 'stateWrite', 'reservation', 'outcomeWrite', 'health',
    'lockReleaseFailed', 'httpCalls', 'httpStatus', 'pendingCount', 'newCount', 'childRows', 'invalidRows', 'duplicateRows'].forEach(function (k) {
    assert.equal(r[k], 'REDACTED', 'answer field ' + k + ' is replaced');
  });
  assert.equal(r.layer, 'NATIVE'); assert.equal(r.enabled, true); assert.equal(r.extra, undefined);
  // the same report through the public entry (the leaky stand-in replaces the global wrapper)
  W.ctx.__leakyWrapper = leaky;
  vm.runInContext('KMChatApprovalWrapper = __leakyWrapper', W.ctx);
  const out = W.run([]);
  const L = oneLine(out, codes);
  ['mode', 'outcome', 'reason', 'decision', 'delivery', 'deliveryDetail', 'stateWrite', 'reservation', 'outcomeWrite', 'health',
    'lockReleaseFailed', 'httpCalls', 'httpStatus', 'pendingCount', 'newCount', 'childRows', 'invalidRows', 'duplicateRows'].forEach(function (k) {
    assert.equal(L[k], 'REDACTED', 'line field ' + k + ' is replaced');
  });
  assert.equal(L.degraded, '1', 'a degraded object becomes a flag');
  // the line builder on its own, given raw secrets of every type
  const direct = vm.runInContext('KMChatApprovalNative.reportLine(__evil)', W.ctx);
  parseLine(direct, codes);
  [null, undefined, 'x', 7, [TOKEN]].forEach(function (junk, i) {
    W.ctx.__junk = junk;
    parseLine(vm.runInContext('KMChatApprovalNative.reportLine(__junk)', W.ctx), codes);
  });
  // 2. real paths, with the secret planted in a property, an error text or a response
  const cases = [
    [{ enabled: HOOK }, 'DISABLED', 'MASTER_SWITCH_OFF'],
    [{ enabled: 'ENABLED', mode: TOKEN, hook: HOOK, mention: MENTION }, 'OFF', 'MODE_UNRECOGNISED'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK + EMAIL, mention: MENTION }, 'NOT_CONFIGURED', 'WEBHOOK_MALFORMED'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: EMAIL }, 'NOT_CONFIGURED', 'MENTION_ID_MALFORMED'],
    [{ enabled: 'ENABLED', getThrows: true }, 'DISABLED', 'SWITCH_UNREADABLE'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, tryLockThrows: true }, 'LOCK_ERROR', '-'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, uuid: function () { throw new Error(LEAK_EXC + EMAIL); } }, 'WORKER_ID_UNAVAILABLE', '-'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, valuesThrows: true }, 'PENDING_READ_FAILED', 'SHEET_THREW'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, rows: [planRow(HOOK, EMAIL)] }, 'SEND_ACCEPTED', '-'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, serve: function () { throw new Error(LEAK_EXC + HOOK + EMAIL); } }, 'SEND_UNKNOWN', '-'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, serve: function () { return response(500, errText(500) + EMAIL); } }, 'SEND_UNKNOWN', '-'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, serve: function () { return response(200, 'ok ' + LEAK_BODY + EMAIL); } }, 'SEND_UNKNOWN', '-'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, serve: function () { return response(TOKEN, LEAK_BODY); } }, 'SEND_UNKNOWN', '-'],
    [{ enabled: 'ENABLED', mode: 'LIVE', hook: HOOK, mention: MENTION, serve: function () { return { getResponseCode: function () { throw new Error(LEAK_EXC + HOOK); }, getContentText: function () { return LEAK_BODY; } }; } }, 'SEND_UNKNOWN', '-']
  ];
  cases.forEach(function (c, i) {
    const V = world(src, c[0]);
    const o = V.run([]);
    assert.equal(o.report.outcome, c[1], 'case ' + i);
    Object.keys(o.report).forEach(function (k) { assert.notEqual(o.report[k], 'REDACTED', 'case ' + i + ': a real code word is never redacted (' + k + ')'); });
    const Lc = oneLine(o, codes);
    assert.equal(Lc.outcome, c[1], 'case ' + i); assert.equal(Lc.reason, c[2], 'case ' + i);
    LINE_KEYS.forEach(function (k) { assert.notEqual(Lc[k], 'REDACTED', 'case ' + i + ': line field ' + k); });
    assert.ok(V.fetch.length <= 1, 'case ' + i + ': at most one fetch');
  });
};

// ------------------------------------------------------------------ runner

Object.keys(S).forEach(function (name) { test(name, function () { S[name](NATIVE_SRC); }); });

test('the native file is an unmounted candidate: own folder, ES5, ASCII, no literal address or id, named by no router, manifest, bundle or trigger file', function () {
  assert.equal(NATIVE_SRC.indexOf(BACKSLASH), -1, 'no backslash in the native source');
  for (let j = 0; j < NATIVE_SRC.length; j++) { const cc = NATIVE_SRC.charCodeAt(j); assert.ok(cc === 10 || (cc >= 32 && cc <= 126), 'ASCII source at ' + j); }
  ['http' + ':/' + '/', 'https' + ':/' + '/', 'googleapis', 'spaces/', '@', 'docs.google', 'script.google', 'openById', 'openByUrl', 'newTrigger', 'ScriptApp',
    'Logger', 'appendRow', 'setValue', 'deleteProperty', 'deleteAllProperties', 'setProperties', 'getDocumentLock', 'getUserLock',
    'HtmlService', 'ContentService', 'doGet', 'doPost', 'google.script', 'arguments', 'eval', 'Function('].forEach(function (w) {
    assert.equal(NATIVE_SRC.indexOf(w), -1, 'the native source must not contain ' + w);
  });
  // R11 (intended change): the report line is written to the console, through ONE call site only.
  assert.equal(NATIVE_SRC.split('console.log(').length - 1, 1, 'exactly one console.log call');
  assert.equal(NATIVE_SRC.split('console').length - 1, 1, 'console is named only at that one call');
  ['SEND_ACCEPTED', 'SEND_RATE_LIMITED', 'SEND_REJECTED', 'SEND_UNKNOWN', 'REDACTED', 'RUN'].forEach(function (w) {
    assert.ok(require(NATIVE_PATH).CODES.indexOf(w) !== -1, 'composed or native code word ' + w + ' is in the fixed list');
  });
  // Top-level functions: the private silent scan and ONE public entry whose whole body is the delegation.
  const topFns = NATIVE_SRC.split(LF).filter(function (l) { return l.indexOf('function ') === 0; });
  assert.deepEqual(topFns, ['function kmChatApprovalNativeScan_() {', 'function kmChatApprovalReminderRun() {', 'function kmChatApprovalPreview() {'],
    'three top-level functions, no parameters (REV20: the read-only preview)');
  assert.equal(NATIVE_SRC.split('function kmChatApprovalPreview() {' + LF)[1].split(LF + '}')[0], '  return KMChatApprovalNative.preview();',
    'the preview entry only delegates to the read-only preview');
  const pub = NATIVE_SRC.split('function kmChatApprovalReminderRun() {' + LF)[1].split(LF + '}')[0];
  assert.equal(pub, '  return KMChatApprovalNative.run();', 'the public entry only delegates to the scan');
  [CORE_SRC, WRAP_SRC, ADAPT_SRC].forEach(function (s) {
    assert.equal(s.split(LF).filter(function (l) { return l.indexOf('function ') === 0; }).length, 0, 'sibling candidates declare no top-level function');
  });
  const words = NATIVE_SRC.split(/[^A-Za-z0-9_$]+/);
  ['let', 'const', 'class', 'async', 'await', 'Map', 'Set', 'Promise', 'Symbol'].forEach(function (kw) { assert.equal(words.indexOf(kw), -1, 'ES5 only: ' + kw); });
  assert.equal(NATIVE_SRC.indexOf('=>'), -1); assert.equal(NATIVE_SRC.indexOf('`'), -1);
  // R12 (intended change): the folder also holds the TEST-only service diagnostic candidate, tested by chat-approval-native-diag-stub.test.cjs.
  assert.deepEqual(fs.readdirSync(path.dirname(NATIVE_PATH)).sort(), ['chat-approval-native-adapter-candidate.js', 'chat-approval-native-diagnostic-candidate.js']);
  assert.equal(path.dirname(NATIVE_PATH).split(path.sep).slice(-3).join('/'), 'specs/candidates/chat-approval-native');
  const N = require(NATIVE_PATH);
  assert.deepEqual(Object.keys(N).sort(), ['CODES', 'ENABLED_KEY', 'ENABLED_VALUE', 'LINE_KEYS', 'PREVIEW_CODES', 'SHEET_NAME', 'STATE_KEYS', 'preview', 'reportLine', 'run', 'scan', 'scanWith']);
  assert.equal(N.ENABLED_KEY, 'KM_CHAT_APPROVAL_ENABLED'); assert.equal(N.ENABLED_VALUE, 'ENABLED');
  assert.deepEqual(N.LINE_KEYS, LINE_KEYS);
  assert.equal(N.run.length, 0, 'run takes no parameter');
  // The code-word list is fixed, upper-case words only, and covers every code word the sibling
  // core and wrapper (and this file) can put in a report; property names (KM_*) are not code words.
  N.CODES.forEach(function (c) { assert.ok(/^[A-Z][A-Z0-9_]{1,63}$/.test(c), 'code word ' + c); });
  N.PREVIEW_CODES.forEach(function (c) { assert.equal(N.CODES.indexOf(c), -1, 'preview word ' + c + ' stays out of the scan list'); });
  [CORE_SRC, WRAP_SRC, NATIVE_SRC].forEach(function (s, i) {
    (s.match(/'[A-Z][A-Z0-9_]+'/g) || []).map(function (q) { return q.slice(1, -1); }).filter(function (w) { return w.indexOf('KM_') !== 0 && w.slice(-1) !== '_'; }).forEach(function (w) {
      // REV20: the preview's own words are in PREVIEW_CODES (native only), never in the scan's list
      assert.ok(N.CODES.indexOf(w) !== -1 || (i === 2 && N.PREVIEW_CODES.indexOf(w) !== -1), 'source ' + i + ': code word ' + w + ' is in the fixed list');
    });
  });
  // specific files only: the router, the manifest, the generated bundle, and every file that creates a trigger
  const AS = path.join(__dirname, '..', 'specs', 'active', 'apps-script');
  const files = ['01_router.gs', 'appsscript.json', '90_generated_supply_planning_bundle.gs', '44_gap_materialization_scheduler.gs',
    '45_api_v1_automation_schedule.gs', '46_api_v1_gap_materialization_job.gs', '49_api_v1_weekly_recommendation_job.gs', '74_api_v1_overseas_allocation_preview_job.gs'];
  files.forEach(function (f) {
    const p = path.join(AS, f);
    assert.ok(fs.existsSync(p), f + ' exists (the check is not vacuous)');
    const s = fs.readFileSync(p, 'utf8');
    ['chat-approval', 'KMChatApproval', 'kmChatApprovalNativeScan_', 'kmChatApprovalReminderRun', 'KM_CHAT_APPROVAL', 'KM_CHATN_'].forEach(function (w) {
      assert.equal(s.indexOf(w), -1, f + ' must not name ' + w);
    });
  });
  // R11 exposure facts read from the repository copies only (the real project is NOT VERIFIED):
  // the router serves no HTML page (so no client page of it can reach a public function through a
  // browser call) and the manifest declares no API-executable entry.
  const router = fs.readFileSync(path.join(AS, '01_router.gs'), 'utf8');
  ['HtmlService', 'google.script.run'].forEach(function (w) { assert.equal(router.indexOf(w), -1, 'the router does not use ' + w); });
  assert.equal(fs.readFileSync(path.join(AS, 'appsscript.json'), 'utf8').indexOf('executionApi'), -1, 'the manifest declares no API-executable entry');
  const ROOT = path.join(__dirname, '..', '..');
  const hits = fs.readdirSync(ROOT).filter(function (f) {
    if (f.slice(-5) !== '.html') return false;
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    return s.indexOf('chat-approval') !== -1 || s.indexOf('kmChatApproval') !== -1 || s.indexOf('KMChatApproval') !== -1;
  });
  assert.deepEqual(hits, []);
  assert.equal(fs.existsSync(path.join(AS, 'chat-approval-native-adapter-candidate.js')), false);
});

// ------------------------------------------------------------------ mutants (in memory only; no file is rewritten)

const MUTANTS = [
  ['N01 any non-empty switch value turns it on', "return v === ENABLED_VALUE ? 'ON' : 'OFF';", "return v ? 'ON' : 'OFF';", 'default OFF'],
  ['N02 the switch is not checked', "if (sw !== 'ON') return stopped('DISABLED', 'MASTER_SWITCH_OFF');", '', 'default OFF'],
  ['N03 an unreadable switch is not its own answer', "if (sw === 'UNREADABLE') return stopped('DISABLED', 'SWITCH_UNREADABLE');", '', 'default OFF'],
  ['N04 any property may be written', "if (STATE_KEYS.indexOf(key) === -1) throw refusal('PROPERTY_WRITE_REFUSED');", '', 'guards:'],
  ['N05 redirects allowed by the native fetch', 'options.followRedirects !== false ||', '', 'guards:'],
  ['N06 the fetch exception is passed up as it is', "throw refusal(slow ? 'FETCH_TIMEOUT' : 'FETCH_EXCEPTION', slow);", 'throw eFetch;', 'exceptions:'],
  ['N07 a timeout is not recognised', 'var slow = looksLikeTimeout(eFetch);', 'var slow = false;', 'exceptions:'],
  ['N08 the wrapper report is returned as it is', 'return cleanReport(rep);', 'return rep;', 'redaction:'],
  // R11: N09 re-anchored to the fixed code-word list (intended: the old shape filter let an upper-case token through)
  ['N09 a string field passes by its shape, not by the fixed list', "if (typeof v === 'string' && CODES.indexOf(v) !== -1) return v;", "if (typeof v === 'string' && /^[A-Z0-9_]{0,64}$/.test(v)) return v;", 'report line:'],
  ['N10 hasLock always says released', 'hasLock: function () { return current ? current.hasLock() === true : false; }', 'hasLock: function () { return false; }', 'not sent keeps the cooldown'],
  ['N11 a missing sheet reads as empty', "if (!sh) throw refusal('SHEET_MISSING');", 'if (!sh) return [];', 'sheet:'],
  ['N12 the worker id is not checked', "if (!/^[0-9A-Za-z]{24}$/.test(id)) throw refusal('WORKER_ID_UNAVAILABLE');", '', 'worker id:'],
  ['N13 a second fetch (retry)', 'return svc.UrlFetchApp.fetch(url, options);', 'svc.UrlFetchApp.fetch(url, options); return svc.UrlFetchApp.fetch(url, options);', 'accepted:'],
  ['N14 the clock runs late by an hour', 'return { now: function () { return new Date().getTime(); } };', 'return { now: function () { return new Date().getTime() - 3600000; } };', 'policy through'],
  ['N15 an internal error is reported as the raw exception', "var r = stopped('INTERNAL_ERROR', 'NATIVE');", "var r = stopped('INTERNAL_ERROR', String(eAny && eAny.message));", 'redaction:'],
  // R11 manual entry and report line
  ['N16 the public entry hands a caller-supplied service set to the scan', '  return KMChatApprovalNative.run();',
    '  var a = arguments[0]; return (a && a.svc) ? KMChatApprovalNative.scanWith(a.svc, a.mods) : KMChatApprovalNative.run();', 'manual entry:'],
  ['N17 an OFF run writes no report line', '    emit(reportLine(rep));', '    if (rep.enabled !== false) emit(reportLine(rep));', 'manual entry:'],
  ['N18 any string field passes', "if (typeof v === 'string' && CODES.indexOf(v) !== -1) return v;", "if (typeof v === 'string') return v;", 'redaction:'],
  ['N19 counts are not bounded', 'v >= 0 && v <= COUNT_MAX', 'v >= 0', 'report line:'],
  ['N20 the run reads another property for its report', "    try { rep = scan(); } catch (eRun) { rep = stopped('INTERNAL_ERROR', 'RUN'); }",
    "    try { PropertiesService.getScriptProperties().getProperty('KM_CHAT_APPROVAL_MODE'); } catch (eX) {} try { rep = scan(); } catch (eRun) { rep = stopped('INTERNAL_ERROR', 'RUN'); }", 'manual entry:'],
  // R17-H2 environment binding
  ['N21 LIVE allowed outside the Production database', "if (mode === 'LIVE' && env !== 'PRODUCTION') return 'LIVE_OUTSIDE_PRODUCTION';", '', 'wrong environment: LIVE outside'],
  ['N22 TEST allowed on the Production database', "if (mode === 'TEST' && env !== 'NON_PRODUCTION') return 'TEST_IN_PRODUCTION';", '', 'wrong environment: LIVE outside'],
  ['N23 an unknown environment is let through', "if (env === 'UNKNOWN') return 'ENVIRONMENT_UNKNOWN';", '', 'wrong environment: an environment'],
  // R17-H2b (intended re-anchor): the gate now also receives the wrapper for the TEST destination check
  ['N24 the environment gate is not called', 'var wrongEnv = environmentRefusal(store, svc, mods.wrapper, scope);', 'var wrongEnv = null;', 'wrong environment: LIVE outside'],
  ['N25 signed digest bytes are not corrected', 'b = d[i] < 0 ? d[i] + 256 : d[i];', 'b = d[i];', 'wrong environment: LIVE outside'],
  ['N26 the Production fingerprint drifts from the router profile', "var PRODUCTION_DB_FP = '" + PROD_FP + "';", "var PRODUCTION_DB_FP = '0000000000000000';", 'wrong environment: the Production fingerprint'],
  // R17-H2b: TEST bound to the approved Sandbox database and TEST Space
  ['N27 TEST runs on any non-Production database again', "if (mode === 'TEST') return testApprovalRefusal(store, svc, wrapper, dbFp, scope);", '', 'wrong environment: TEST runs only'],
  ['N28 the approved database is not compared', "if (dbFp !== approvedDb) return 'TEST_DB_NOT_APPROVED';", '', 'wrong environment: TEST runs only'],
  ['N29 the approved destination is not compared', "if (fingerprintOf(svc, space) !== approvedSpace) return 'TEST_DESTINATION_NOT_APPROVED';", '', 'wrong environment: TEST runs only'],
  ['N30 missing approvals are let through', "if (!isFingerprint(approvedDb) || !isFingerprint(approvedSpace)) return 'TEST_APPROVAL_UNSET';", '', 'wrong environment: TEST runs only'],
  // R17-H2c: one TEST send ever under the ONE_SEND limit
  ['N31 the used one-send limit is not enforced', "if (st !== null && st !== undefined && st !== '') return 'TEST_ONE_SEND_USED';", '', 'formal Space one-message exception'],
  ['N32 a malformed limit is treated as no limit', "if (limit !== ONE_SEND) return 'TEST_APPROVAL_UNSET';", '', 'formal Space one-message exception'],
  ['N33 the limit is never consulted', 'var limited = testSendLimitRefusal(store, scope);', 'var limited = null;', 'formal Space one-message exception'],
  // R17-H2d: the designated TEST plan
  ['N34 the plan scope is not applied where the rows are read', "return planFp !== '' ? onlyPlan(svc, values, planFp) : values;", 'return values;', 'TEST plan scope: every TEST send path'],
  ['N35 a missing plan fingerprint is not its own refusal', "if (planFp === null || planFp === undefined || planFp === '') return 'TEST_PLAN_SCOPE_UNSET';", '', 'TEST plan scope: a missing or malformed'],
  ['N36 a malformed plan fingerprint is accepted', "if (!isFingerprint(planFp)) return 'TEST_PLAN_SCOPE_MALFORMED';", '', 'TEST plan scope: a missing or malformed'],
  ['N37 the plan scope is never consulted', 'return testPlanScopeRefusal(store, scope);', 'return null;', 'TEST plan scope: every TEST send path'],
  ['N38 the plan scope is checked before the used one-send limit', 'var limited = testSendLimitRefusal(store, scope);', 'var limited = testPlanScopeRefusal(store, scope) || testSendLimitRefusal(store, scope);', 'TEST plan scope: after a used send'],
  ['N39 the plan id is not trimmed as the core reads it', "if (typeof v === 'string') return v.trim();", "if (typeof v === 'string') return v;", 'TEST plan scope: every TEST send path'],
  ['N40 a mode changed after the environment check is not noticed', "if (key === MODE_KEY && v !== checkedMode) { modeWatch.changed = true; throw refusal('MODE_CHANGED'); }", '', 'TEST plan scope: a mode that changes'],
  ['N41 LIVE reads the TEST plan key', "if (mode === 'TEST') return testApprovalRefusal(store, svc, wrapper, dbFp, scope);",
    "if (mode === 'TEST') return testApprovalRefusal(store, svc, wrapper, dbFp, scope);" + LF + '    testPlanScopeRefusal(store, scope);', 'TEST plan scope: LIVE ignores the key'],
  // R17-H2d review follow-up
  ['N42 the sheet adapter reads TEST rows without a scope', "if (checkedMode === 'TEST' && planFp === '') throw refusal('PLAN_SCOPE_UNREADABLE');", '', 'TEST plan scope: defence in depth'],
  ['N43 the one-send limit is not handed into the lock', 'oneSend: scope.oneSend === true', 'oneSend: false', 'TEST plan scope: ONE_SEND is re-checked inside the lock'],
  ['N44 a numeric plan id is not read as its text', "if (typeof v === 'number' && isFinite(v)) return String(v);", '', 'TEST plan scope: a numeric plan id'],
  ['N45 every row is hashed again', "if (!has(cache, key)) cache[key] = fingerprintOf(svc, id);", 'cache[key] = fingerprintOf(svc, id);', 'TEST plan scope: a numeric plan id'],
  ['N46 a changed mode is not named', "if (modeWatch.changed === true) rep.reason = 'MODE_CHANGED';", '', 'TEST plan scope: a mode that changes']
];

test('mutants: each deliberate fault in the native file is caught by the scenario written for it', function (t) {
  const names = Object.keys(S);
  MUTANTS.forEach(function (m) {
    assert.equal(NATIVE_SRC.split(m[1]).length, 2, m[0] + ': the anchor must occur exactly once');
    const mutant = NATIVE_SRC.split(m[1]).join(m[2]);
    const killers = [];
    names.forEach(function (n) {
      try { S[n](mutant); } catch (e) {
        assert.ok(e && e.name === 'AssertionError', m[0] + ': killed by an assertion, not by a crash (' + (e && e.message) + ')');
        killers.push(n);
      }
    });
    assert.ok(killers.some(function (n) { return n.indexOf(m[3]) === 0; }), m[0] + ': not caught by its own scenario "' + m[3] + '" (caught by: ' + killers.join(' | ') + ')');
    t.diagnostic(m[0].slice(0, 3) + ' caught by ' + killers.length + ' scenario(s), including its own');
  });
  assert.equal(MUTANTS.length, 46);
});
