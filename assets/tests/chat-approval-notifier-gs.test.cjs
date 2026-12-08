'use strict';
/*
 * CHAT-E2E package H (R17-H1/H3): the ACTIVE Apps Script module 86_chat_approval_notifier.gs.
 *
 * What this pins:
 *   - ONE SOURCE. 86_ is the four candidate files (core, wrapper, HTTP adapter, native adapter),
 *     unchanged and in that order, plus a build stamp, exactly as assets/tools/build-chat-approval-
 *     notifier-gs.cjs assembles them. Editing 86_ by hand, or a candidate without rebuilding, fails.
 *   - The module runs as one file against stand-in Apps Script services: OFF, wrong environment,
 *     a TEST send, and a second scan inside the cooldown with zero HTTP.
 *   - ISOLATION (11.1.3 / 11.1.6). The module writes only its two state properties: no sheet,
 *     Drive, document, mail or trigger write exists in it. The Shipping Plan Submit / approve /
 *     cancel handlers, the Shipment handlers, the router, the health module, the manifest, the
 *     bundle and the automation / scheduler / job files never name it, and it never names the
 *     Shipment Confirm or automation-schedule surfaces: a Chat failure cannot reach Submit, stock,
 *     PO or shipment events, and the 10:00 reminder shares nothing with the 18:00 Confirm schedule.
 *   - NAMES. No other public active .gs declares its top-level names. Private files (00_config*,
 *     66_*, 84_*) are never read: that part is NOT VERIFIED and reported as such.
 * What it cannot show: anything about the real services, a real webhook, a real trigger or the
 * real sheet. Those are native checks (Codex, after Owner approval).
 *
 * Run:  node --test assets/tests/chat-approval-notifier-gs.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..', '..');
const AS = path.join(ROOT, 'assets', 'specs', 'active', 'apps-script');
const TOOL_PATH = path.join(ROOT, 'assets', 'tools', 'build-chat-approval-notifier-gs.cjs');
// The file name comes from the build tool (the integration owner may rename the module: change
// DEFAULT_OUT_NAME in the tool, rebuild, and this test follows).
const GS_NAME = (fs.existsSync(TOOL_PATH) && require(TOOL_PATH).OUT_NAME) || '86_chat_approval_notifier.gs';
const GS_PATH = path.join(AS, GS_NAME);
const CR = String.fromCharCode(13), LF = String.fromCharCode(10);
function readLf(p) { return fs.readFileSync(p, 'utf8').split(CR).join(''); }
// Private files are never opened (repository rule R13 section 7).
function isPrivate(name) { return /^(00_config|66_|84_|\.env)/.test(name); }

function gsText() {
  assert.ok(fs.existsSync(GS_PATH), GS_NAME + ' exists in the active apps-script folder');
  return readLf(GS_PATH);
}

// ------------------------------------------------------------------ one source

test('one source: 86_ equals the four candidate files assembled by the build tool, with its stamp', function () {
  assert.ok(fs.existsSync(TOOL_PATH), 'the build tool exists');
  const tool = require(TOOL_PATH);
  const built = tool.build();
  assert.equal(gsText(), built, '86_ is exactly the tool output (rebuild with: node assets/tools/build-chat-approval-notifier-gs.cjs --write)');
  // every candidate appears verbatim, once, in the fixed order
  let at = -1;
  tool.SOURCES.forEach(function (rel) {
    const src = readLf(path.join(ROOT, rel));
    const i = built.indexOf(src);
    assert.ok(i > at, rel + ' appears verbatim and after the previous source');
    assert.equal(built.indexOf(src, i + 1), -1, rel + ' appears once');
    at = i;
  });
  assert.deepEqual(tool.SOURCES, [
    'assets/specs/candidates/chat-approval/chat-approval-cooldown-core.js',
    'assets/specs/candidates/chat-approval-wrapper/chat-approval-wrapper-candidate.js',
    'assets/specs/candidates/chat-approval-http-adapter/chat-approval-http-adapter-candidate.js',
    'assets/specs/candidates/chat-approval-native/chat-approval-native-adapter-candidate.js'
  ]);
  const m = /^var KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_ = '([A-Z0-9-]+)';$/m.exec(built);
  assert.ok(m, 'one build stamp constant');
  assert.equal(m[1], tool.STAMP);
  assert.ok(/^CHAT-APPROVAL-NOTIFIER-\d{8}-[A-Z0-9]+$/.test(tool.STAMP), 'stamp shape');
  // the TEST-only diagnostic is NOT part of the active module
  assert.equal(built.indexOf('kmChatApprovalTestServiceProbe'), -1, 'the TEST diagnostic stays a candidate');
});

test('86_ is plain ES5 and ASCII, parses, and declares exactly its own top-level names', function () {
  const s = gsText();
  for (let j = 0; j < s.length; j++) { const cc = s.charCodeAt(j); assert.ok(cc === 10 || (cc >= 32 && cc <= 126), 'ASCII at ' + j); }
  assert.doesNotThrow(function () { new vm.Script(s, { filename: GS_NAME }); }, 'parses');
  // code only (comments removed, the same way the core purity test does)
  const code = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  [/=>/, /\blet\b/, /\bconst\b/, /`/, /\bclass\b/, /\basync\b/, /\bawait\b/, /\bPromise\b/, /\bSymbol\b/, /\bnew (Set|Map)\b/].forEach(function (re) {
    assert.equal(re.test(code), false, 'ES5 only: ' + re);
  });
  const tops = s.split(LF).filter(function (l) { return /^(var|function) /.test(l); }).map(function (l) { return /^(?:var|function) ([A-Za-z0-9_$]+)/.exec(l)[1]; });
  assert.deepEqual(tops.slice().sort(), TOP_NAMES.slice().sort(), 'top-level names');
});
const TOP_NAMES = ['KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_', 'KMChatApprovalCooldown', 'KMChatApprovalWrapper', 'KMChatApprovalHttpAdapter',
  'KMChatApprovalNative', 'kmChatApprovalNativeScan_', 'kmChatApprovalReminderRun', 'kmChatApprovalPreview'];

// ------------------------------------------------------------------ the module as one file

const PROD_FP = (function () {
  const prof = fs.readFileSync(path.join(AS, '01_router.gs'), 'utf8').split('var RTR_PRODUCTION_PROFILE_ = {')[1];
  const m = prof && /"db_fp":\s*"([0-9a-f]{16})"/.exec(prof);
  if (!m) throw new Error('01_router.gs: RTR_PRODUCTION_PROFILE_.db_fp not found');
  return m[1];
})();
const PROD_DB_ID = 'SYNTHETIC-PRODUCTION-DB', OTHER_DB_ID = 'SYNTHETIC-SANDBOX-DB';
function fp16(text) { return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex').slice(0, 16); }
const HOOK = 'https://chat.googleapis.com/v1/spaces/SYNTHETIC-GS/messages?key=synthetickeygs&token=SYNTHETICTOKENGS';
const MENTION = '100000000000000000088';
const HOUR = 3600000;
const HEADER = ['shipping_plan_id', 'parent_shipping_plan_id', 'shipping_plan_no', 'status', 'plan_version', 'submitted_at', 'completed_at'];

function gsWorld(cfg) {
  const W = { now: Date.UTC(2026, 11, 3, 5, 0, 0), fetch: [], bodies: [], sets: [], lockCalls: 0, held: null, logs: [], sheetWrites: 0 };
  const store = new Map();
  Object.keys(cfg.props || {}).forEach(function (k) { store.set(k, cfg.props[k]); });
  W.store = store;
  const props = {
    getProperty: function (k) { return store.has(k) ? store.get(k) : null; },
    setProperty: function (k, v) { W.sets.push(k); store.set(k, String(v)); return props; }
  };
  function lock() {
    const me = {
      tryLock: function () { W.lockCalls++; if (W.held) return false; W.held = me; return true; },
      releaseLock: function () { if (W.held === me) W.held = null; },
      hasLock: function () { return W.held === me; }
    };
    return me;
  }
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length === 0) super(W.now); else super(...a); } static now() { return W.now; } }
  const rows = cfg.rows || [];
  const sb = {
    PropertiesService: { getScriptProperties: function () { return props; } },
    LockService: { getScriptLock: lock },
    SpreadsheetApp: {
      getActiveSpreadsheet: function () {
        return {
          getId: function () { return cfg.dbId !== undefined ? cfg.dbId : (cfg.prod ? PROD_DB_ID : OTHER_DB_ID); },
          getSheetByName: function (n) {
            if (n !== 'shipping_plans') return null;
            return { getDataRange: function () { return { getValues: function () { return [HEADER.slice()].concat(rows.map(function (r) { return r.slice(); })); } }; } };
          }
        };
      }
    },
    UrlFetchApp: { fetch: function (url, o) { W.fetch.push(url); W.bodies.push(JSON.parse(o.payload).text); return { getResponseCode: function () { return 200; }, getContentText: function () { return JSON.stringify({ name: 'spaces/SYNTHETIC-GS/messages/M1' }); }, getHeaders: function () { return {}; } }; } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
      computeDigest: function (a, text) {
        const buf = text === PROD_DB_ID ? Buffer.concat([Buffer.from(PROD_FP, 'hex'), Buffer.alloc(24)]) : crypto.createHash('sha256').update(String(text), 'utf8').digest();
        return Array.prototype.map.call(buf, function (b) { return b > 127 ? b - 256 : b; });
      },
      getUuid: function () { return '0123456789abcdef0123456789abcdef'.replace(/(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'); }
    },
    console: { log: function (l) { W.logs.push(String(l)); } },
    Date: FakeDate
  };
  const ctx = vm.createContext(sb);
  vm.runInContext(gsText(), ctx, { filename: GS_NAME });
  W.run = function (at) { if (at !== undefined) W.now = at; return JSON.parse(JSON.stringify(vm.runInContext('kmChatApprovalReminderRun()', ctx))); };
  W.ctx = ctx;
  return W;
}
function lineField(line, k) { const m = new RegExp(' ' + k + '=([^ ]*)').exec(line); return m ? m[1] : null; }

test('86_ alone: OFF reads only the switch; Sandbox in LIVE is refused; TEST sends once, then zero HTTP inside the cooldown', function () {
  // default OFF
  const off = gsWorld({ props: {} });
  const r0 = off.run();
  assert.equal(r0.outcome, 'DISABLED'); assert.equal(off.fetch.length, 0); assert.deepEqual(off.sets, []); assert.equal(off.lockCalls, 0);
  assert.equal(off.logs.length, 1); assert.equal(lineField(off.logs[0], 'outcome'), 'DISABLED');
  // a Sandbox project (non-Production database) switched to LIVE with a LIVE webhook and mention
  const sbx = gsWorld({ props: { KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'LIVE', KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL: HOOK, KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID: MENTION },
    rows: [['P1', 'P1', 'WSP-P1', 'pending_approval', 1, '2026-12-03 12:00:00', '']] });
  const r1 = sbx.run();
  assert.equal(r1.outcome, 'WRONG_ENVIRONMENT'); assert.equal(r1.reason, 'LIVE_OUTSIDE_PRODUCTION');
  assert.equal(sbx.fetch.length, 0, 'a Sandbox project never posts in LIVE'); assert.deepEqual(sbx.sets, []); assert.equal(sbx.lockCalls, 0);
  // TEST on a non-Production database: one send, then a rescan inside the cooldown with zero HTTP
  const testProps = { KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'TEST', KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: HOOK, KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: MENTION,
    KM_CHAT_APPROVAL_TEST_DB_FP: fp16(OTHER_DB_ID), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16('SYNTHETIC-GS'), KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16('TEST-CHAT-H-0001') };
  const fixture = [['TEST-CHAT-H-0001', 'TEST-CHAT-H-0001', 'WSP-TEST-CHAT-H-0001', 'pending_approval', 1, '2026-12-03 12:00:00', '']];
  // R17-H2b: TEST on a non-Production database that is NOT the approved Sandbox (a copied project): refused, zero send
  const copy = gsWorld({ props: testProps, rows: fixture, dbId: 'SYNTHETIC-COPIED-PROJECT-DB' });
  const rc = copy.run();
  assert.equal(rc.outcome, 'WRONG_ENVIRONMENT'); assert.equal(rc.reason, 'TEST_DB_NOT_APPROVED');
  assert.equal(copy.fetch.length, 0); assert.deepEqual(copy.sets, []); assert.equal(copy.lockCalls, 0);
  assert.equal(copy.logs.join(' ').indexOf(fp16(OTHER_DB_ID)), -1, 'the approval value is never logged');
  // TEST on the approved Sandbox towards the approved TEST Space: one send, then zero HTTP inside the cooldown
  const t = gsWorld({ props: testProps, rows: fixture });
  const t0 = Date.UTC(2026, 11, 3, 5, 0, 0);       // 13:00 Taipei
  const r2 = t.run(t0);
  assert.equal(r2.outcome, 'SEND_ACCEPTED'); assert.equal(r2.mode, 'TEST'); assert.equal(t.fetch.length, 1);
  t.sets.forEach(function (k) { assert.equal(k, 'KM_CHATN_TEST_STATE'); });
  const r3 = t.run(t0 + 5 * 60000);
  assert.equal(r3.httpCalls, 0); assert.equal(t.fetch.length, 1, 'no second message inside the cooldown');
  // the stamp is a global of the project
  assert.ok(/^CHAT-APPROVAL-NOTIFIER-/.test(vm.runInContext('KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_', t.ctx)));
  void HOUR;
});

// R17-H2c (Owner approval 12.14.4): the approved TEST destination IS the formal Space; at most ONE
// TEST message, no TEST trigger there. Through the generated module: one send, then 0 on every
// later run (inside the cooldown, after it with a new plan, at the next two 10:00 windows).
test('86_ alone, formal-Space one-message exception: one TEST send, then every later run sends 0', function () {
  const FORMAL = 'SYNTHETIC-FORMAL-SPACE';
  const formalHook = 'https://chat.googleapis.com/v1/spaces/' + FORMAL + '/messages?key=synthetickeygs&token=SYNTHETICTOKENGS';
  const props = { KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'TEST', KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: formalHook,
    KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: MENTION, KM_CHAT_APPROVAL_TEST_DB_FP: fp16(OTHER_DB_ID), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16(FORMAL),
    KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_SEND', KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16('TEST-CHAT-H-0001') };
  const rows = [['TEST-CHAT-H-0001', 'TEST-CHAT-H-0001', 'WSP-TEST-CHAT-H-0001', 'pending_approval', 1, '2026-12-03 12:00:00', '']];
  const w = gsWorld({ props: props, rows: rows });
  const t0 = Date.UTC(2026, 11, 3, 5, 0, 0);       // 13:00 Taipei
  assert.equal(w.run(t0).outcome, 'SEND_ACCEPTED');
  assert.equal(w.fetch.length, 1);
  assert.equal(w.run(t0 + 5 * 60000).httpCalls, 0, 'second run (A8) sends 0');
  rows.push(['TEST-CHAT-H-0002', 'TEST-CHAT-H-0002', 'WSP-TEST-CHAT-H-0002', 'pending_approval', 1, '2026-12-03 17:00:00', '']);
  [t0 + 4 * HOUR, t0 + 21 * HOUR + 5 * 60000, t0 + 45 * HOUR + 5 * 60000].forEach(function (at, i) {
    const r = w.run(at);
    assert.equal(r.httpCalls, 0, 'later run ' + i); assert.equal(r.reason, 'TEST_ONE_SEND_USED', 'later run ' + i);
  });
  assert.equal(w.fetch.length, 1, 'exactly one message to the formal Space');
  assert.equal(w.logs.join(' ').indexOf(fp16(FORMAL)), -1, 'the Space approval is never logged');
  assert.equal(w.logs.join(' ').indexOf(FORMAL), -1, 'the Space id is never logged');
});

// R17-H2d (Owner CHAT-SCOPE-0, CODE-CHAT-1 / SET-CHAT-1): the Sandbox holds other pending plans. Through the
// generated module, the one TEST message names only the designated plan (KM_CHAT_APPROVAL_TEST_PLAN_FP), at
// 13:00 (new notice) and at 10:05 Taipei (daily branch); the other plans never reach the message or the line.
test('86_ H2D: with other pending plans present, the one TEST message counts and names only the designated plan', function () {
  const FORMAL = 'SYNTHETIC-FORMAL-SPACE';
  const formalHook = 'https://chat.googleapis.com/v1/spaces/' + FORMAL + '/messages?key=synthetickeygs&token=SYNTHETICTOKENGS';
  const props = { KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'TEST', KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: formalHook,
    KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: MENTION, KM_CHAT_APPROVAL_TEST_DB_FP: fp16(OTHER_DB_ID), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16(FORMAL),
    KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_SEND', KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16('SP-TESTCHAIN-1') };
  const others = [['SP-OTHER-0042', '', 'WSP-OTHER-0042', 'pending_approval', 2, '2026-12-01 09:00:00', ''],
    ['SP-OTHER-0043', 'SP-OTHER-0043', 'WSP-OTHER-0043', 'pending_approval', 1, '2026-12-02 15:00:00', '']];
  const mine = ['SP-TESTCHAIN-1', 'SP-TESTCHAIN-1', 'WSP-TESTCHAIN-1', 'pending_approval', 1, '2026-12-04 11:00:00', ''];
  [Date.UTC(2026, 11, 4, 5, 0, 0), Date.UTC(2026, 11, 5, 2, 5, 0)].forEach(function (at, i) {
    const w = gsWorld({ props: Object.assign({}, props), rows: others.concat([mine]) });
    assert.equal(vm.runInContext('KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_', w.ctx), 'CHAT-APPROVAL-NOTIFIER-20261206-RO4');
    const r = w.run(at);
    assert.equal(r.outcome, 'SEND_ACCEPTED', 'run ' + i); assert.equal(r.decision, i === 0 ? 'SEND_NEW' : 'SEND_DAILY', 'run ' + i);
    assert.equal(r.pendingCount, 1, 'run ' + i); assert.equal(w.bodies.length, 1);
    assert.ok(w.bodies[0].indexOf('WSP-TESTCHAIN-1') !== -1, 'the designated plan is named');
    assert.ok(w.bodies[0].indexOf('1 Shipping Plan is') !== -1, 'one plan counted');
    const r2 = w.run(at + 60000);
    assert.equal(r2.httpCalls, 0); assert.equal(r2.reason, 'TEST_ONE_SEND_USED');
    w.store.set('KM_CHAT_APPROVAL_TEST_PLAN_FP', fp16('SP-OTHER-0042'));
    assert.equal(w.run(at + 4 * HOUR).httpCalls, 0, 'pointing the scope at another plan after the send sends nothing');
    const all = w.bodies.join(LF) + LF + w.logs.join(LF);
    ['SP-OTHER-0042', 'WSP-OTHER-0042', 'SP-OTHER-0043', 'WSP-OTHER-0043'].forEach(function (x) { assert.equal(all.indexOf(x), -1, x + ' never leaves the Sandbox'); });
  });
  // without the key, TEST is refused: zero lock, zero HTTP, no state
  const p2 = Object.assign({}, props); delete p2.KM_CHAT_APPROVAL_TEST_PLAN_FP;
  const z = gsWorld({ props: p2, rows: others.concat([mine]) });
  const rz = z.run(Date.UTC(2026, 11, 4, 5, 0, 0));
  assert.equal(rz.outcome, 'WRONG_ENVIRONMENT'); assert.equal(rz.reason, 'TEST_PLAN_SCOPE_UNSET');
  assert.equal(z.fetch.length, 0); assert.equal(z.lockCalls, 0); assert.deepEqual(z.sets, []);
  // review nit 3: a designated plan that is a CHILD row (parent names another plan) is not an approvable
  // unit: SKIP, nothing sent, the one send stays unused; numeric ids match as their text
  const child = ['SP-TESTCHAIN-1', 'SP-PARENT-9', 'WSP-TESTCHAIN-1', 'pending_approval', 1, '2026-12-04 11:00:00', ''];
  const c = gsWorld({ props: Object.assign({}, props), rows: others.concat([child]) });
  const rc = c.run(Date.UTC(2026, 11, 4, 5, 0, 0));
  assert.equal(rc.decision, 'SKIP_NOTHING_PENDING'); assert.equal(c.fetch.length, 0); assert.equal(c.store.has('KM_CHATN_TEST_STATE'), false);
  const n = gsWorld({ props: Object.assign({}, props, { KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16('777') }), rows: others.concat([[777, '', 'WSP-777', 'pending_approval', 1, '2026-12-04 11:00:00', '']]) });
  const rn = n.run(Date.UTC(2026, 11, 4, 5, 0, 0));
  assert.equal(rn.outcome, 'SEND_ACCEPTED'); assert.equal(rn.pendingCount, 1);
  assert.equal(n.bodies[0].indexOf('OTHER'), -1);
});

// review nit 2: ONE_SEND survives only while KM_CHAT_APPROVAL_TEST_SEND_LIMIT stays. Deleting the limit
// after the one send turns the limit off (ordinary TEST: cooldown rules only). The card therefore forbids
// deleting it; this test pins that behaviour so the card's STOP check stays true.
test('86_ H2D: deleting the send limit after the one send turns ONE_SEND off (the card must never delete it)', function () {
  const FORMAL = 'SYNTHETIC-FORMAL-SPACE';
  const formalHook = 'https://chat.googleapis.com/v1/spaces/' + FORMAL + '/messages?key=synthetickeygs&token=SYNTHETICTOKENGS';
  const props = { KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'TEST', KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: formalHook,
    KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: MENTION, KM_CHAT_APPROVAL_TEST_DB_FP: fp16(OTHER_DB_ID), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16(FORMAL),
    KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_SEND', KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16('SP-TESTCHAIN-1') };
  const w = gsWorld({ props: props, rows: [['SP-TESTCHAIN-1', '', 'WSP-TESTCHAIN-1', 'pending_approval', 1, '2026-12-04 11:00:00', '']] });
  const t0 = Date.UTC(2026, 11, 4, 5, 0, 0);
  assert.equal(w.run(t0).outcome, 'SEND_ACCEPTED');
  assert.equal(w.run(t0 + 21 * HOUR + 5 * 60000).reason, 'TEST_ONE_SEND_USED', 'with the limit: next 10:05 sends 0');
  w.store.delete('KM_CHAT_APPROVAL_TEST_SEND_LIMIT');
  assert.equal(w.run(t0 + 21 * HOUR + 6 * 60000).outcome, 'SEND_ACCEPTED', 'without the limit the daily goes out: never delete it');
  assert.equal(w.fetch.length, 2);
});

// ------------------------------------------------------------------ isolation (11.1.3, 11.1.6)

test('86_ writes nothing but its own state: no sheet, Drive, document, mail, trigger or other property write exists in it', function () {
  const s = gsText();
  ['setValue', 'setValues', 'appendRow', 'deleteRow', 'insertRow', 'insertSheet', 'deleteSheet', '.clear(', 'clearContent', 'copyTo(', 'moveTo(',
    'DriveApp', 'DocumentApp', 'SlidesApp', 'MailApp', 'GmailApp', 'CalendarApp', 'ScriptApp', 'newTrigger', 'deleteTrigger',
    'deleteProperty', 'deleteAllProperties', 'setProperties', 'getUserProperties', 'getDocumentProperties', 'getDocumentLock', 'getUserLock',
    'openById', 'openByUrl', 'HtmlService', 'ContentService', 'doGet', 'doPost', 'google.script', 'eval(', 'Function(', 'Logger.'].forEach(function (w) {
    assert.equal(s.indexOf(w), -1, '86_ must not contain ' + w);
  });
  // the only property write is guarded to the two state keys (wrapper path) plus, REV11, the TEST slot ledger (native path)
  assert.equal(s.split('store.setProperty(').length - 1, 1, 'one property write call site');
  assert.ok(s.indexOf("if (WRITE_KEYS.indexOf(key) === -1) throw refusal('PROPERTY_WRITE_REFUSED');") !== -1, 'the one write site is guarded');
  assert.ok(s.indexOf("var WRITE_KEYS = STATE_KEYS.concat([TEST_SLOTS_KEY]);") !== -1);
  assert.ok(s.indexOf("var TEST_SLOTS_KEY = 'KM_CHATN_TEST_SLOTS';") !== -1);
  assert.ok(s.indexOf("if (STATE_KEYS.indexOf(key) === -1) throw refusal('PROPERTY_WRITE_REFUSED');") !== -1, 'the write is guarded to the state keys');
  assert.ok(s.indexOf("var STATE_KEYS = ['KM_CHATN_TEST_STATE', 'KM_CHATN_LIVE_STATE'];") !== -1);
  // the one external call
  assert.equal(s.split('UrlFetchApp.fetch(').length - 1, 1, 'one fetch call site');
});

const CHAT_WORDS = ['86_chat_approval', 'chat-approval', 'KMChatApproval', 'kmChatApproval', 'KM_CHAT_APPROVAL', 'KM_CHATN_'];

test('Submit, approve, cancel, Shipment, router, health, manifest, bundle and every scheduler/job file never name the notifier', function () {
  const files = ['11_shipping_plan_handlers.gs', '12_shipment_handlers.gs', '22_shipment_dispatch_handlers.gs', '01_router.gs',
    '63_api_v1_system_health.gs', 'appsscript.json', '90_generated_supply_planning_bundle.gs', '44_gap_materialization_scheduler.gs',
    '45_api_v1_automation_schedule.gs', '46_api_v1_gap_materialization_job.gs', '48_api_v1_request_order_draft_job.gs',
    '49_api_v1_weekly_recommendation_job.gs', '74_api_v1_overseas_allocation_preview_job.gs'];
  files.forEach(function (f) {
    const p = path.join(AS, f);
    assert.ok(fs.existsSync(p), f + ' exists (the check is not vacuous)');
    let s = fs.readFileSync(p, 'utf8');
    // The health register / Production profile may name the build stamp symbol (SHARED_HUNKS H4), nothing else.
    if (f === '63_api_v1_system_health.gs' || f === '01_router.gs') s = s.split('KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_').join('');
    CHAT_WORDS.forEach(function (w) { assert.equal(s.indexOf(w), -1, f + ' must not name ' + w); });
  });
  // The Submit request itself makes no external call: a Chat failure cannot change its answer.
  assert.equal(fs.readFileSync(path.join(AS, '11_shipping_plan_handlers.gs'), 'utf8').indexOf('UrlFetchApp'), -1, '11_ makes no external call');
  // The async Shipment Confirm job (another owner's reserved 89_ file) is not in this tree; if it
  // arrives, it must not name the notifier either.
  const confirm = path.join(AS, '89_api_v1_shipment_confirm_job.gs');
  if (fs.existsSync(confirm)) {
    const s = fs.readFileSync(confirm, 'utf8');
    CHAT_WORDS.forEach(function (w) { assert.equal(s.indexOf(w), -1, '89_ must not name ' + w); });
  }
});

test('the 10:00 reminder shares no key, entry or schedule with Shipment Confirm or the automation schedule', function () {
  const s = gsText();
  ['confirmShipment', 'ShipmentConfirm', 'shipmentConfirm', 'automationSchedule', 'AUTOMATION', 'dispatch', 'Dispatch', '18:00', 'atHour', 'nearMinute',
    'everyMinutes', 'everyHours', 'shipment_events', 'purchase_order', 'inventory'].forEach(function (w) {
    assert.equal(s.indexOf(w), -1, '86_ must not name ' + w);
  });
  // its own property names all carry the Chat prefixes
  (s.match(/'KM_[A-Z0-9_]+'/g) || []).forEach(function (q) {
    assert.ok(/^'KM_CHAT(_APPROVAL|N)_/.test(q), 'property name ' + q + ' carries a Chat prefix');
  });
});

test('no other public active .gs declares the notifier names (private files are NOT VERIFIED)', function () {
  const names = fs.readdirSync(AS).filter(function (f) { return /\.gs$/.test(f) && f !== GS_NAME; });
  const publicNames = names.filter(function (f) { return !isPrivate(f); });
  assert.ok(publicNames.length > 50, 'the check reads the public files');
  publicNames.forEach(function (f) {
    const s = fs.readFileSync(path.join(AS, f), 'utf8');
    TOP_NAMES.forEach(function (n) {
      assert.equal(new RegExp('(^|[^A-Za-z0-9_$])(var|function|let|const)\\s+' + n.replace(/\$/g, '\\$') + '([^A-Za-z0-9_$]|$)', 'm').test(s), false, f + ' declares ' + n);
    });
  });
  // the numbers used by others: 86_ is the only 86_, 84_/85_ are not used by this module
  assert.deepEqual(names.filter(function (f) { return /^86_/.test(f); }), [], 'no other 86_ file');
});

// R17-H2b: the Sandbox project already holds 86_site_sku_planning.gs. That file is NOT tracked in this
// repository (not read here). The tool's clash check lets Codex test any project file for the
// notifier's top-level names and property names without printing the file; it is pinned here on
// synthetic text, and the result for the real Sandbox file is a Codex step (TEST table A1).
test('clash check: reports exactly the notifier names another file declares or uses, and nothing of its content', function () {
  const tool = require(TOOL_PATH);
  assert.equal(typeof tool.clashCheck, 'function');
  assert.deepEqual(tool.TOP_NAMES.slice().sort(), TOP_NAMES.slice().sort(), 'the tool checks the same top-level names');
  const clean = 'var SSP_BUILD_VERSION_ = "X";\nfunction handleSiteSkuPlanning_(b) { return b; }\nvar SECRETMARKER = 1;\n';
  assert.deepEqual(tool.clashCheck(clean), { clash: false, names: [], properties: [] });
  const bad = clean + 'function kmChatApprovalReminderRun() {}\nvar  KMChatApprovalNative = {};\nx.getProperty("KM_CHATN_TEST_STATE");\n';
  const r = tool.clashCheck(bad);
  assert.equal(r.clash, true);
  assert.deepEqual(r.names, ['KMChatApprovalNative', 'kmChatApprovalReminderRun']);
  assert.deepEqual(r.properties, ['KM_CHATN_TEST_STATE']);
  assert.equal(JSON.stringify(r).indexOf('SECRETMARKER'), -1, 'no content of the checked file is returned');
  // a name that only CONTAINS a notifier name is not a clash
  assert.equal(tool.clashCheck('function kmChatApprovalReminderRunOld() {}').clash, false);
  // the default output name is the coordinator's allocation; a rename is one constant
  assert.equal(tool.OUT_NAME, '86_chat_approval_notifier.gs');
  assert.equal(tool.OUT_REL, 'assets/specs/active/apps-script/' + tool.OUT_NAME);
});

test('the manifest already allows the one external call and keeps the Taipei time zone; no change is needed', function () {
  const m = JSON.parse(fs.readFileSync(path.join(AS, 'appsscript.json'), 'utf8'));
  assert.ok(m.oauthScopes.indexOf('https://www.googleapis.com/auth/script.external_request') !== -1);
  assert.equal(m.timeZone, 'Asia/Taipei');
});
