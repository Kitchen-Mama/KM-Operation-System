'use strict';
/*
 * Builds the active Chat approval notifier module (CHAT-E2E package H) from the four candidate
 * files, unchanged and in a fixed order, plus one build stamp. The candidates stay the only
 * source; assets/tests/chat-approval-notifier-gs.test.cjs fails when the module differs from
 * build().
 *
 *   node assets/tools/build-chat-approval-notifier-gs.cjs --check            exit 0 when current
 *   node assets/tools/build-chat-approval-notifier-gs.cjs --write            (re)write (CRLF on disk)
 *   node assets/tools/build-chat-approval-notifier-gs.cjs --clash <file...>  name/property clash check
 *
 * The output file name is ONE constant (OUT_NAME). The integration owner may rename the module:
 * change OUT_NAME, run --write, delete the old file; the test follows OUT_NAME.
 *
 * --clash reads the given project files (for example a Sandbox-only file such as
 * 86_site_sku_planning.gs that is not tracked in this repository) and prints, per file, only its
 * base name, CLASH or NO_CLASH, and which of the notifier's OWN top-level names / property names it
 * declares or uses. It never prints any content of the checked file.
 *
 * Build mode reads only the four public candidate files; never any other apps-script file.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT_NAME = '86_chat_approval_notifier.gs';
const OUT_REL = 'assets/specs/active/apps-script/' + OUT_NAME;
const STAMP = 'CHAT-APPROVAL-NOTIFIER-20261208-RO6';
const SOURCES = [
  'assets/specs/candidates/chat-approval/chat-approval-cooldown-core.js',
  'assets/specs/candidates/chat-approval-wrapper/chat-approval-wrapper-candidate.js',
  'assets/specs/candidates/chat-approval-http-adapter/chat-approval-http-adapter-candidate.js',
  'assets/specs/candidates/chat-approval-native/chat-approval-native-adapter-candidate.js'
];
// Every global the module declares, and every Script Property it reads or writes.
const TOP_NAMES = ['KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_', 'KMChatApprovalCooldown', 'KMChatApprovalWrapper', 'KMChatApprovalHttpAdapter',
  'KMChatApprovalNative', 'kmChatApprovalNativeScan_', 'kmChatApprovalReminderRun', 'kmChatApprovalPreview'];
const PROPERTY_NAMES = ['KM_CHAT_APPROVAL_ENABLED', 'KM_CHAT_APPROVAL_MODE', 'KM_CHAT_APPROVAL_SITE_URL', 'KM_CHAT_APPROVAL_LIVE_SCHEDULE',
  'KM_CHAT_APPROVAL_TEST_WEBHOOK_URL', 'KM_CHAT_APPROVAL_TEST_MENTION_USER_ID', 'KM_CHAT_APPROVAL_TEST_DB_FP', 'KM_CHAT_APPROVAL_TEST_SPACE_FP',
  'KM_CHAT_APPROVAL_TEST_SEND_LIMIT', 'KM_CHAT_APPROVAL_TEST_PLAN_FP', 'KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT', 'KM_CHAT_APPROVAL_RO_ENABLED', 'KM_CHAT_APPROVAL_TEST_RO_FP', 'KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL', 'KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID', 'KM_CHATN_TEST_STATE', 'KM_CHATN_LIVE_STATE', 'KM_CHATN_TEST_SLOTS', 'KM_CHATN_TEST_DIAG_MARKER'];
const CR = String.fromCharCode(13), LF = String.fromCharCode(10);
const IDENT = 'A-Za-z0-9_$';

function readLf(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8').split(CR).join(''); }

function build() {
  const head = [
    '/*',
    ' * ' + OUT_NAME + ' - Shipping Plan approval reminder for Google Chat (CHAT-E2E, package H).',
    ' *',
    ' * GENERATED. Do not edit here. Source: the four candidate files named below, unchanged, in this',
    ' * order; rebuild with: node assets/tools/build-chat-approval-notifier-gs.cjs --write',
    ' *',
    ' * DEFAULT OFF. Nothing runs unless Script Property KM_CHAT_APPROVAL_ENABLED is exactly ENABLED and',
    ' * KM_CHAT_APPROVAL_MODE is TEST or LIVE with that mode fully configured. LIVE runs only on the',
    ' * Production database. TEST runs only on the approved Sandbox database towards the approved TEST',
    ' * Space (operator-filled KM_CHAT_APPROVAL_TEST_DB_FP / KM_CHAT_APPROVAL_TEST_SPACE_FP), and counts',
    ' * only the one designated plan (KM_CHAT_APPROVAL_TEST_PLAN_FP). Entry:',
    ' * kmChatApprovalReminderRun (no parameter); nothing in this project calls it and this file creates',
    ' * no trigger. It reads the shipping_plans sheet (and request_orders only when',
    ' * KM_CHAT_APPROVAL_RO_ENABLED is ENABLED; TEST: only KM_CHAT_APPROVAL_TEST_RO_FP), writes only KM_CHATN_TEST_STATE or',
    ' * KM_CHATN_LIVE_STATE (and, only under the TEST limit ONE_EACH_KIND, the TEST slot ledger',
    ' * KM_CHATN_TEST_SLOTS), and makes at most one outbound call per run, outside the script lock. The',
    ' * Shipping Plan Submit path does not call it, so a Chat failure never changes a Submit.',
    ' */',
    "var KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_ = '" + STAMP + "';",
    ''
  ];
  const parts = [head.join(LF)];
  SOURCES.forEach(function (rel) {
    let src = readLf(rel);
    if (src.slice(-1) !== LF) src += LF;
    parts.push('// ===== BEGIN ' + rel + ' =====' + LF + src + '// ===== END ' + rel + ' =====' + LF);
  });
  return parts.join(LF);
}

// Which of the notifier's own names another file declares (top level or not) and which of its
// property names it mentions. Returns names only, sorted; never any content of the text.
function clashCheck(text) {
  const s = String(text);
  const names = TOP_NAMES.filter(function (n) {
    return new RegExp('(^|[^' + IDENT + '])(var|function|let|const)[ \t]+' + n.split('$').join('[$]') + '([^' + IDENT + ']|$)', 'm').test(s);
  }).sort();
  const properties = PROPERTY_NAMES.filter(function (p) {
    return new RegExp('(^|[^' + IDENT + '])' + p + '([^' + IDENT + ']|$)').test(s);
  }).sort();
  return { clash: names.length > 0 || properties.length > 0, names: names, properties: properties };
}

function main(argv) {
  const out = path.join(ROOT, OUT_REL);
  if (argv[0] === '--clash') {
    let any = false;
    argv.slice(1).forEach(function (p) {
      const r = clashCheck(fs.readFileSync(p, 'utf8'));
      if (r.clash) any = true;
      process.stdout.write(path.basename(p) + ' ' + (r.clash ? 'CLASH' : 'NO_CLASH') + ' names=[' + r.names.join(',') + '] properties=[' + r.properties.join(',') + ']' + LF);
    });
    return any ? 1 : 0;
  }
  const text = build();
  if (argv.indexOf('--write') !== -1) {
    fs.writeFileSync(out, text.split(LF).join(CR + LF));
    process.stdout.write('wrote ' + OUT_REL + ' (' + text.length + ' chars, stamp ' + STAMP + ')' + LF);
    return 0;
  }
  if (argv.indexOf('--check') !== -1) {
    const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split(CR).join('') : null;
    const ok = cur === text;
    process.stdout.write((ok ? 'CURRENT ' : 'STALE ') + OUT_REL + LF);
    return ok ? 0 : 1;
  }
  process.stdout.write('usage: --check | --write | --clash <file...>' + LF);
  return 2;
}

module.exports = { build: build, clashCheck: clashCheck, SOURCES: SOURCES.slice(), TOP_NAMES: TOP_NAMES.slice(),
  PROPERTY_NAMES: PROPERTY_NAMES.slice(), STAMP: STAMP, OUT_NAME: OUT_NAME, OUT_REL: OUT_REL };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
