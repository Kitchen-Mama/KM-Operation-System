/*
 * Chat approval notifier - Apps Script native adapters (R7 CANDIDATE, DEFAULT OFF, NOT MOUNTED).
 *
 * STATUS: candidate. This file is not in assets/specs/active/apps-script, and it is not named by
 * any router, manifest, bundle, page or trigger. Nothing calls it. It was run ONLY in Node, against
 * stand-ins of the Apps Script services (assets/tests/chat-approval-native-stub.test.cjs). It was
 * never run against the real property store, the real lock, the real sheet, the real fetch
 * service or a real webhook. Every statement below about a Google service is from its public
 * documentation and is NOT VERIFIED here.
 *
 * What it is: the binding of the wrapper's adapter interface
 * (chat-approval-wrapper-candidate.js) to the Apps Script services:
 *   props        PropertiesService.getScriptProperties()   getProperty / setProperty
 *   lock         LockService.getScriptLock()               tryLock / releaseLock / hasLock
 *   clock        Date                                      epoch milliseconds
 *   newWorkerId  Utilities.getUuid()                       24 characters of [0-9a-f]
 *   sheet        SpreadsheetApp.getActiveSpreadsheet()     the shipping_plans range, READ ONLY
 *   http         the HTTP adapter candidate over UrlFetchApp.fetch
 * It needs, in the same Apps Script project, the three sibling candidate files (core, wrapper,
 * HTTP adapter). It changes none of their rules: the 3-hour cooldown from the reservation, the
 * daily 10:00 Taipei reminder that a cooldown may skip and that is never made up, NOT_SENT that
 * keeps the cooldown, a throw that is stored as UNKNOWN, the HTTP call outside the lock, the
 * compare-and-set of the outcome and the fixed message text all live there.
 *
 * MASTER SWITCH. Before anything else, ONE property is read: KM_CHAT_APPROVAL_ENABLED. Unless it
 * holds exactly the text ENABLED, the answer is DISABLED and nothing else happens: no other
 * property is read, no property is written, no lock is taken, no sheet is read, no fetch is made.
 * The switch is separate from the wrapper's mode property: both must be set for a scan to run.
 *
 * What this layer adds, on top of the sibling rules:
 *   - ENVIRONMENT BINDING (R17-H2). After the switch, and before the lock: mode LIVE runs only when
 *     the bound spreadsheet is the Production database (its 16-hex SHA-256 fingerprint equals the
 *     public 01_router.gs Production profile db_fp). R17-H2b: mode TEST runs only on the APPROVED
 *     Sandbox database and only towards the APPROVED TEST Space (two operator-filled fingerprint
 *     properties), never on just any other database. A mismatch, missing approvals, or an
 *     environment that cannot be established answers WRONG_ENVIRONMENT with no lock, no write,
 *     no sheet data read and no fetch.
 *   - TEST PLAN SCOPE (R17-H2d). TEST also requires KM_CHAT_APPROVAL_TEST_PLAN_FP, the 16-hex
 *     fingerprint of ONE designated Shipping Plan id. The plan rows are cut down to that plan where
 *     they are read, so every TEST message counts and names only it; other pending plans are never
 *     counted, listed or changed. Missing or malformed: WRONG_ENVIRONMENT TEST_PLAN_SCOPE_UNSET /
 *     TEST_PLAN_SCOPE_MALFORMED before the lock. A used one-send limit is checked before the
 *     scope, so no scope change can send again. LIVE never reads the key. A mode that changes
 *     after this check stops the wrapper before the lock.
 *   - WRITES ONLY THE STATE. setProperty refuses any key other than the two state keys
 *     (KM_CHATN_TEST_STATE / KM_CHATN_LIVE_STATE). It can never overwrite the switch, the mode,
 *     a webhook address or a mention id. The one other write is this layer's own TEST slot ledger
 *     (KM_CHATN_TEST_SLOTS, REV11 below), never reachable through the wrapper's setProperty.
 *   - REV11 (DA-2) TWO-KIND TEST LIMIT. KM_CHAT_APPROVAL_TEST_SEND_LIMIT = ONE_EACH_KIND allows at
 *     most one new notice (N) and one daily reminder (D) for the designated plan towards the
 *     approved TEST Space, before the fixed expiry KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT (epoch
 *     ms, at most 72h ahead of any run). Each slot is claimed under the lock, after the core has
 *     decided the kind and before the state reservation and any HTTP call, in KM_CHATN_TEST_SLOTS,
 *     bound to the plan, Space and expiry. D needs N used first; N is refused 09:50-11:00 Taipei.
 *     An existing TEST state without a ledger (ONE_SEND / used / audit) is refused, never cleared.
 *     The ledger is never reset. LIVE, ordinary TEST and ONE_SEND never read or write it.
 *   - REV19 REQUEST ORDERS. Off unless KM_CHAT_APPROVAL_RO_ENABLED is exactly ENABLED; then the
 *     request_orders sheet is read too (read only) and its Pending Approval rows are counted as RO
 *     rounds next to the Shipping Plans, in the same messages, cooldown and daily reminder. In TEST
 *     the designated Request Order is REQUIRED (KM_CHAT_APPROVAL_TEST_RO_FP, the first 16 hex of
 *     SHA-256 of its request_order_id); only that order reaches the wrapper. Missing or malformed:
 *     WRONG_ENVIRONMENT TEST_RO_SCOPE_UNSET / TEST_RO_SCOPE_MALFORMED before the lock. Under
 *     ONE_EACH_KIND the ledger also binds that fingerprint (r); a ledger without r accepts no RO.
 *     The Request Order handlers never call this file: a notice can never undo a Submit or block an
 *     approval. No trigger is created here.
 *   - FETCH OPTIONS ARE CHECKED AGAIN. The fetch passed to the HTTP adapter refuses to call the
 *     service unless the options say method post, followRedirects false, muteHttpExceptions true,
 *     a JSON content type and certificate checks on. It calls the service at most once.
 *   - TIMEOUT. The fetch service has no settable timeout (public documentation). A thrown fetch
 *     error is classed as a timeout when its text says so; the text is looked at for that one
 *     yes/no and then dropped. Timeout and any other throw both end UNKNOWN in the core. An
 *     execution killed by the Apps Script time limit during the fetch leaves the reservation
 *     awaiting its outcome; the core then treats it as told once it goes stale. NOT VERIFIED.
 *   - ONE REPORT LINE (R11). The answer is a copy of the wrapper's report reduced to a fixed list
 *     of code words, counts from 0 to 100000 and flags; any other value becomes REDACTED. The
 *     public entry writes that answer as ONE log line (the emit function below):
 *       KM_CHAT_APPROVAL_REPORT v=1 at=<UTC time to the second> layer=NATIVE enabled=0|1 mode=...
 *     with fixed keys in a fixed order. Nothing else is ever written to a log. Neither the answer
 *     nor the line ever holds the webhook address, a key, a token, the mention id, an email, the
 *     message text, a response body or an exception text. The silent scan writes no line.
 *   - TWO ENTRIES (R11). kmChatApprovalNativeScan_ (private, silent) and kmChatApprovalReminderRun
 *     (public, no parameter, the scan plus its line; the manual entry and the future trigger
 *     target). A trailing underscore keeps a function away from client browser calls (public
 *     documentation); that alone does not prove whether the editor or a trigger can run it, and
 *     neither fact has been checked on a real project. Creating a trigger needs its own approval.
 *
 * Accepted (a 2xx with the documented answer shape) means Google accepted the message. It does
 * not mean the approver received a notification or read it.
 *
 * Plain ES5. The Apps Script services are looked up as globals only when the switch is on.
 */
var KMChatApprovalNative = (function () {
  'use strict';

  var ENABLED_KEY = 'KM_CHAT_APPROVAL_ENABLED';
  var ENABLED_VALUE = 'ENABLED';
  var SHEET_NAME = 'shipping_plans';
  var WORKER_ID_CHARS = 24;
  var STATE_KEYS = ['KM_CHATN_TEST_STATE', 'KM_CHATN_LIVE_STATE'];
  // R17-H2: environment binding. The mode property (read by the wrapper too) and the database the
  // project is bound to must agree: LIVE only on the Production database, TEST only on any other.
  // The Production database is recognised by the project's existing public identity: the first 16
  // hex of SHA-256 of the bound spreadsheet id, the same value as 01_router.gs
  // RTR_PRODUCTION_PROFILE_.db_fp (a test pins the two equal). It is a constant here, not read from
  // 01_, because a Sandbox project carries its own router profile.
  var MODE_KEY = 'KM_CHAT_APPROVAL_MODE';
  var PRODUCTION_DB_FP = '8fa2c42600619bf8';
  // R17-H2b: the approved TEST target, filled by the operator (names only in the repository).
  var TEST_DB_FP_KEY = 'KM_CHAT_APPROVAL_TEST_DB_FP';
  var TEST_SPACE_FP_KEY = 'KM_CHAT_APPROVAL_TEST_SPACE_FP';
  var TEST_WEBHOOK_KEY = 'KM_CHAT_APPROVAL_TEST_WEBHOOK_URL';
  // R17-H2c: optional TEST send limit. Absent = ordinary TEST (cooldown rules only). ONE_SEND = at
  // most one TEST send ever: once the TEST state exists, every later TEST run is refused before
  // the lock. Any other value is refused. Used for the Owner's one-message exception in the formal
  // Space (12.14.4).
  var TEST_SEND_LIMIT_KEY = 'KM_CHAT_APPROVAL_TEST_SEND_LIMIT';
  var ONE_SEND = 'ONE_SEND';
  // REV11 (DA-2): one new notice plus one daily reminder (see the header).
  var ONE_EACH_KIND = 'ONE_EACH_KIND';
  var TWO_KIND_EXPIRES_KEY = 'KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT';
  var TEST_SLOTS_KEY = 'KM_CHATN_TEST_SLOTS';
  var WRITE_KEYS = STATE_KEYS.concat([TEST_SLOTS_KEY]);
  var TWO_KIND_MAX_AHEAD_MS = 72 * 3600000;
  var TPE_OFFSET_MS = 8 * 3600000;
  var NEW_BLACKOUT_FROM_MIN = 9 * 60 + 50;
  var NEW_BLACKOUT_UNTIL_MIN = 11 * 60;
  // R17-H2d: the designated TEST plan, REQUIRED in TEST (testPlanScopeRefusal / onlyPlan below).
  var TEST_PLAN_FP_KEY = 'KM_CHAT_APPROVAL_TEST_PLAN_FP';
  var PLAN_ID_COLUMN = 'shipping_plan_id';
  // REV19: Request Order Pending Approval (see the header).
  var RO_ENABLED_KEY = 'KM_CHAT_APPROVAL_RO_ENABLED';
  var TEST_RO_FP_KEY = 'KM_CHAT_APPROVAL_TEST_RO_FP';
  var RO_SHEET_NAME = 'request_orders';
  var RO_ID_COLUMN = 'request_order_id';
  var REPORT_KEYS = ['mode', 'outcome', 'reason', 'decision', 'httpCalls', 'delivery', 'deliveryDetail', 'httpStatus',
    'stateWrite', 'reservation', 'outcomeWrite', 'lockReleaseFailed', 'health', 'pendingCount', 'newCount',
    'childRows', 'invalidRows', 'duplicateRows', 'degraded'];
  var COUNT_FIELDS = ['httpCalls', 'httpStatus', 'pendingCount', 'newCount', 'childRows', 'invalidRows', 'duplicateRows'];
  var COUNT_MAX = 100000;
  // R11: the ONLY text a report may carry. Every code word the core, the wrapper, the HTTP adapter
  // and this layer can put into a report field. Anything else, whatever its shape, is REDACTED.
  var CODES = [
    'ABSENT', 'ACCEPTED', 'ADAPTER_NOT_WIRED', 'ALREADY_SETTLED', 'BEFORE_ROWS', 'BEFORE_WRITE', 'BODY_REFUSED',
    'CANDIDATE_FILES_MISSING', 'CLOCK_INVALID', 'CLOCK_THREW', 'COLUMN_MISSING', 'COLUMN_TWICE', 'CONFIG_UNREADABLE',
    'DAILY_DAY', 'DAILY_10_15', 'DEGRADED', 'DESTINATION_REFUSED', 'DISABLED', 'DONE', 'DUE', 'EMPTY', 'ENABLED', 'ENTITY_UNKNOWN', 'ENVIRONMENT_UNKNOWN', 'EXCEPTION',
    'FETCH_EXCEPTION', 'FETCH_OPTIONS_REFUSED', 'FETCH_TIMEOUT', 'FIELDS', 'HTTP', 'HTTP_2XX', 'HTTP_2XX_ODD_BODY',
    'HTTP_429', 'HTTP_4XX', 'HTTP_5XX', 'HTTP_EXCEPTION', 'HTTP_ODD_RESPONSE', 'HTTP_OTHER', 'HTTP_TIMEOUT',
    'INTERNAL_ERROR', 'KIND', 'LIVE', 'LIVE_OUTSIDE_PRODUCTION', 'LOCK_BUSY', 'LOCK_ERROR', 'LOCK_RELEASE_FAILED', 'MASTER_SWITCH_OFF',
    'MENTION_ID_MALFORMED', 'MENTION_ID_MISSING', 'MESSAGE_UNBUILDABLE', 'MODE', 'MODE_CHANGED', 'MODE_FIELD', 'MODE_OFF_OR_ABSENT',
    'MODE_UNRECOGNISED', 'NATIVE', 'NEW_WAITING_FOR_COOLDOWN', 'NONE', 'NOTHING_NEW', 'NOTHING_TO_SAY', 'NOT_AN_OBJECT',
    'NOT_ATTEMPTED', 'NOT_A_STRING', 'NOT_CONFIGURED', 'NOT_CONFIRMED', 'NOT_IN_WINDOW', 'NOT_JSON', 'NOT_NEEDED',
    'NOT_SENT', 'NOT_SERIALISABLE', 'NOT_STORED', 'NOT_WRITTEN', 'NOW_NOT_EPOCH_MS', 'NO_HEADER_ROW', 'NON_PRODUCTION', 'NS', 'ODD_BODY', 'ONE_EACH_KIND', 'ONE_SEND',
    'ODD_RESPONSE', 'OFF', 'OK', 'OLDER_THAN_APPLIED', 'ON', 'ONLY_CHILD_ROWS', 'ONLY_INVALID_ROWS', 'OPERATOR_TOKEN',
    'OUTCOME', 'OVERSIZED', 'PENDING_OVER_CAPACITY', 'PENDING_READ_FAILED', 'PENDING_UNREADABLE', 'PLAN_ID_BLANK', 'PLAN_SCOPE_UNREADABLE', 'PRODUCTION',
    'PROPERTY_WRITE_REFUSED', 'RATE_LIMITED', 'READBACK_FAILED', 'READBACK_MISMATCH', 'READY', 'READ_FAILED', 'REDACTED',
    'REJ', 'REJECTED', 'RESERVATION_ID', 'RESERVATION_ID_INVALID', 'RESERVATION_MISSING', 'RESERVATION_NOT_CURRENT',
    'REVISION', 'RL', 'RO', 'RO_SCOPE_UNREADABLE', 'RO_SHEET_THREW', 'ROWS_NOT_AN_ARRAY', 'ROW_NOT_AN_OBJECT', 'ROW_NOT_A_LIST', 'RUN', 'SCAN', 'SEND_ACCEPTED',
    'SEND_DAILY', 'SEND_NEW', 'SEND_RATE_LIMITED', 'SEND_REJECTED', 'SEND_UNKNOWN', 'SETS', 'SETTINGS',
    'SETTLED_NOT_SENT', 'SET_DUPLICATE', 'SET_MEMBER', 'SET_OVER_CAP', 'SHEET_MISSING', 'SHEET_THREW', 'SKIPPED',
    'SKIP_COOLDOWN', 'SKIP_DAILY_ALREADY_DONE', 'SKIP_DAILY_IN_COOLDOWN', 'SKIP_NOTHING_PENDING', 'SKIP_NO_NEW', 'SKIP_OUTSIDE_SCHEDULE',
    'SNAPSHOT_NOT_STAMPED', 'SNAPSHOT_STALE', 'SNAPSHOT_STAMP', 'SNAPSHOT_STAMP_IN_FUTURE', 'SNAPSHOT_TOO_LARGE', 'SP',
    'SPREADSHEET_UNAVAILABLE', 'STAMP', 'STAMP_IN_FUTURE', 'STATE_ABSENT', 'STATE_CHANGED_UNDER_LOCK', 'STATE_OVERSIZE',
    'STATE_READ_FAILED', 'STATE_REVISION_MISMATCH', 'STATE_UNREADABLE', 'STATE_UNWRITABLE', 'STATE_WRITE_FAILED',
    'STORED', 'SWITCH_UNREADABLE', 'TAKEN_AFTER_NOW', 'TAKEN_AT_INVALID', 'TEST', 'TEST_APPROVAL_UNSET', 'TEST_DB_NOT_APPROVED',
    'TEST_DESTINATION_NOT_APPROVED', 'TEST_IN_PRODUCTION', 'TEST_ONE_SEND_USED', 'TEST_PLAN_SCOPE_MALFORMED', 'TEST_PLAN_SCOPE_UNSET', 'TEST_RO_SCOPE_MALFORMED', 'TEST_RO_SCOPE_UNSET', 'TEST_SLOT_REFUSED',
    'TEST_TWO_KIND_EXPIRED', 'TEST_TWO_KIND_EXPIRY_MALFORMED', 'TEST_TWO_KIND_EXPIRY_TOO_FAR', 'TEST_TWO_KIND_LEDGER_UNREADABLE',
    'TEST_TWO_KIND_LEDGER_WRITE_FAILED', 'TEST_TWO_KIND_NEW_BLACKOUT', 'TEST_TWO_KIND_ORDER', 'TEST_TWO_KIND_SCOPE_MISMATCH',
    'TEST_TWO_KIND_SLOT_USED', 'TEST_TWO_KIND_STATE_PREEXISTS', 'TEST_TWO_KIND_USED', 'TEXT', 'TIMEOUT', 'TOO_OLD', 'UNK',
    'UNKNOWN', 'UNREADABLE', 'UNSETTLED', 'VERSION', 'WATERMARK', 'WEBHOOK_MALFORMED', 'WEBHOOK_MISSING',
    'WEBHOOK_OTHER_MODE_UNVERIFIABLE', 'WEBHOOK_SHARED_BETWEEN_MODES', 'WORKER_ID', 'WORKER_ID_UNAVAILABLE',
    'WRITE_FAILED', 'WRONG_ENVIRONMENT', 'WRONG_MODE'
  ];
  // R11: the one report line. Fixed prefix, these keys in this order, one value each.
  var LINE_PREFIX = 'KM_CHAT_APPROVAL_REPORT';
  var LINE_KEYS = ['v', 'at', 'layer', 'enabled', 'mode', 'outcome', 'reason', 'decision', 'delivery', 'deliveryDetail',
    'httpCalls', 'httpStatus', 'stateWrite', 'reservation', 'outcomeWrite', 'lockReleaseFailed', 'health', 'degraded',
    'pendingCount', 'newCount', 'childRows', 'invalidRows', 'duplicateRows'];

  // A new error that carries a code word and nothing else.
  function refusal(code, isTimeout) {
    var e = new Error(code);
    e.name = 'KMChatNativeError';
    e.kmCode = code;
    if (isTimeout === true) e.kmTimeout = true;
    return e;
  }

  function stopped(outcome, reason) {
    return { layer: 'NATIVE', enabled: false, outcome: outcome, reason: reason, httpCalls: 0 };
  }

  // ---------------------------------------------------------------- the switch

  // true only when the switch property holds exactly ENABLED_VALUE.
  function switchState(store) {
    var v;
    try { v = store.getProperty(ENABLED_KEY); } catch (eRead) { return 'UNREADABLE'; }
    return v === ENABLED_VALUE ? 'ON' : 'OFF';
  }

  // ---------------------------------------------------------------- the environment (R17-H2)

  // The first 16 lower-case hex of SHA-256 of a text, or '' when it cannot be computed.
  function fingerprintOf(svc, text) {
    try {
      if (typeof text !== 'string' || text === '') return '';
      var d = svc.Utilities.computeDigest(svc.Utilities.DigestAlgorithm.SHA_256, text, svc.Utilities.Charset.UTF_8);
      if (!d || d.length < 8) return '';
      var hex = '', i, b;
      for (i = 0; i < 8; i++) {
        b = d[i] < 0 ? d[i] + 256 : d[i];
        hex += (b < 16 ? '0' : '') + b.toString(16);
      }
      return /^[0-9a-f]{16}$/.test(hex) ? hex : '';
    } catch (eFp) {
      return '';
    }
  }

  // The bound database's fingerprint, or '' (unknown). The id itself is never kept, returned or
  // logged. A standalone copy of the project has no bound spreadsheet: unknown. A copy made with
  // its spreadsheet is bound to a NEW spreadsheet id: a different fingerprint.
  function boundDbFingerprint(svc) {
    try {
      var ss = svc.SpreadsheetApp.getActiveSpreadsheet();
      if (!ss) return '';
      return fingerprintOf(svc, ss.getId());
    } catch (eEnv) {
      return '';
    }
  }

  function isFingerprint(v) { return typeof v === 'string' && /^[0-9a-f]{16}$/.test(v); }

  // R17-H2b: TEST is not "any non-Production database". It runs only on the approved Sandbox
  // database and only towards the approved TEST Space. Both approvals are operator-filled Script
  // Properties holding 16-hex fingerprints (never the ids themselves, never in Git or a log):
  // KM_CHAT_APPROVAL_TEST_DB_FP for the bound spreadsheet id, KM_CHAT_APPROVAL_TEST_SPACE_FP for
  // the Space id inside the TEST webhook (parsed by the wrapper's strict address parser).
  function testApprovalRefusal(store, svc, wrapper, dbFp, scope) {
    var approvedDb, approvedSpace, hook, space;
    try {
      approvedDb = store.getProperty(TEST_DB_FP_KEY);
      approvedSpace = store.getProperty(TEST_SPACE_FP_KEY);
    } catch (eA) { return 'CONFIG_UNREADABLE'; }
    if (!isFingerprint(approvedDb) || !isFingerprint(approvedSpace)) return 'TEST_APPROVAL_UNSET';
    if (dbFp !== approvedDb) return 'TEST_DB_NOT_APPROVED';
    try { hook = store.getProperty(TEST_WEBHOOK_KEY); } catch (eH) { return 'CONFIG_UNREADABLE'; }
    try { space = (wrapper && typeof wrapper.webhookSpace === 'function') ? wrapper.webhookSpace(hook) : ''; } catch (eS) { space = ''; }
    if (typeof space !== 'string' || space === '') return 'TEST_DESTINATION_NOT_APPROVED';
    if (fingerprintOf(svc, space) !== approvedSpace) return 'TEST_DESTINATION_NOT_APPROVED';
    if (scope && typeof scope === 'object') scope.spaceFp = approvedSpace;
    // The used one-send limit is checked first: once the TEST state exists, no change to the plan
    // fingerprint (another plan, blank, malformed, removed) can reach the lock or the fetch.
    var limited = testSendLimitRefusal(store, scope);
    if (limited !== null) return limited;
    return testPlanScopeRefusal(store, scope);
  }

  // R17-H2d: the designated TEST plan (Owner CHAT-SCOPE-0, SET-CHAT-1). REQUIRED in TEST:
  // KM_CHAT_APPROVAL_TEST_PLAN_FP holds the first 16 hex of SHA-256 of that plan's exact
  // shipping_plan_id (trimmed text), filled by the operator. Only rows with that id are handed to
  // the wrapper (sheetAdapter below), so every branch of the core - new notice, cooldown, repeat,
  // the daily 10:00 reminder - counts and lists that plan and nothing else. Other plans are only
  // read, never counted, listed or changed. LIVE never reads this key.
  function testPlanScopeRefusal(store, scope) {
    var planFp;
    try { planFp = store.getProperty(TEST_PLAN_FP_KEY); } catch (eP) { return 'CONFIG_UNREADABLE'; }
    if (planFp === null || planFp === undefined || planFp === '') return 'TEST_PLAN_SCOPE_UNSET';
    if (!isFingerprint(planFp)) return 'TEST_PLAN_SCOPE_MALFORMED';
    if (!scope || typeof scope !== 'object') return 'TEST_PLAN_SCOPE_UNSET';
    scope.planFp = planFp;
    var roRefused = roScopeRefusal(store, scope, 'TEST');
    if (roRefused !== null) return roRefused;
    if (scope.twoKind === true) return twoKindRefusal(store, scope);
    return null;
  }

  // R17-H2c: the one-send limit. The state key is written at the reservation, before any HTTP call,
  // so its presence means a send was attempted (accepted, refused, unknown or abandoned): no second.
  // R17-H2d review: when the limit is ONE_SEND, scope.oneSend is set so that the wrapper checks it
  // again INSIDE the lock (ad.oneSend): a run that passed this check while another run was sending
  // finds that run's state under the lock and stops there, with zero HTTP.
  function testSendLimitRefusal(store, scope) {
    var limit, st;
    try { limit = store.getProperty(TEST_SEND_LIMIT_KEY); } catch (eL) { return 'CONFIG_UNREADABLE'; }
    if (limit === null || limit === undefined || limit === '') return null;
    if (limit === ONE_EACH_KIND) return twoKindExpiryRefusal(store, scope);
    if (limit !== ONE_SEND) return 'TEST_APPROVAL_UNSET';
    if (scope && typeof scope === 'object') scope.oneSend = true;
    try { st = store.getProperty(STATE_KEYS[0]); } catch (eSt) { return 'CONFIG_UNREADABLE'; }
    if (st !== null && st !== undefined && st !== '') return 'TEST_ONE_SEND_USED';
    return null;
  }

  // ---------------------------------------------------------------- REV19 Request Orders

  // null when the scan may go on. Off (switch not exactly ENABLED): scope.ro stays false and nothing
  // else is read. On: scope.ro = true; in TEST the designated order's fingerprint is required.
  function roScopeRefusal(store, scope, mode) {
    var on, fp;
    try { on = store.getProperty(RO_ENABLED_KEY); } catch (eR) { return 'CONFIG_UNREADABLE'; }
    if (on !== ENABLED_VALUE) return null;
    scope.ro = true;
    if (mode !== 'TEST') return null;
    try { fp = store.getProperty(TEST_RO_FP_KEY); } catch (eF) { return 'CONFIG_UNREADABLE'; }
    if (fp === null || fp === undefined || fp === '') return 'TEST_RO_SCOPE_UNSET';
    if (!isFingerprint(fp)) return 'TEST_RO_SCOPE_MALFORMED';
    scope.roFp = fp;
    return null;
  }

  // The header row plus only the rows whose id column hashes to fp (the TEST designated order).
  function onlyRowsOf(svc, values, fp, column) {
    if (!isList(values) || values.length < 1 || !isList(values[0])) throw refusal('RO_SCOPE_UNREADABLE');
    var header = values[0], col = -1, out = [header], cache = {}, i, j, row, id, key;
    for (j = 0; j < header.length; j++) {
      if (String(header[j] === null || header[j] === undefined ? '' : header[j]).trim() !== column) continue;
      if (col !== -1) throw refusal('RO_SCOPE_UNREADABLE');
      col = j;
    }
    if (col === -1) throw refusal('RO_SCOPE_UNREADABLE');
    for (i = 1; i < values.length; i++) {
      row = values[i];
      if (!isList(row)) throw refusal('RO_SCOPE_UNREADABLE');
      id = idText(row[col]);
      if (id === '') continue;
      key = '#' + id;
      if (cache[key] === undefined) cache[key] = fingerprintOf(svc, id);   // one hash per distinct id
      if (cache[key] === fp) out.push(row);
    }
    return out;
  }

  // Adds readRequestOrders to the sheet adapter only when Request Orders are on. Read only, like
  // readShippingPlans; a TEST scan without the designated order gets NO rows.
  function withRequestOrders(sheet, svc, scope) {
    if (scope.ro !== true) return sheet;
    var fp = scope.roFp, mode = scope.mode;
    sheet.readRequestOrders = function () {
      if (mode === 'TEST' && fp === '') throw refusal('RO_SCOPE_UNREADABLE');
      var ss = svc.SpreadsheetApp.getActiveSpreadsheet();
      if (!ss) throw refusal('SPREADSHEET_UNAVAILABLE');
      var sh = ss.getSheetByName(RO_SHEET_NAME);
      if (sh === null || sh === undefined) throw refusal('SHEET_MISSING');
      var values = sh.getDataRange().getValues();
      return fp !== '' ? onlyRowsOf(svc, values, fp, RO_ID_COLUMN) : values;
    };
    return sheet;
  }

  // ---------------------------------------------------------------- REV11 two-kind TEST limit

  // The expiry: exactly 13 decimal digits (epoch ms), later than now, at most 72h ahead of now.
  function twoKindExpiryRefusal(store, scope) {
    var raw, exp, now;
    try { raw = store.getProperty(TWO_KIND_EXPIRES_KEY); } catch (eE) { return 'CONFIG_UNREADABLE'; }
    if (typeof raw !== 'string' || !/^[0-9]{13}$/.test(raw)) return 'TEST_TWO_KIND_EXPIRY_MALFORMED';
    exp = parseInt(raw, 10);
    try { now = new Date().getTime(); } catch (eN) { return 'CLOCK_INVALID'; }
    if (typeof now !== 'number' || !isFinite(now) || now <= 0) return 'CLOCK_INVALID';
    if (now >= exp) return 'TEST_TWO_KIND_EXPIRED';
    if (exp - now > TWO_KIND_MAX_AHEAD_MS) return 'TEST_TWO_KIND_EXPIRY_TOO_FAR';
    if (!scope || typeof scope !== 'object') return 'TEST_TWO_KIND_LEDGER_UNREADABLE';
    scope.twoKind = true;
    scope.twoKindExp = exp;
    return null;
  }

  function isSlot(v) {
    return v === null || (!!v && typeof v === 'object' && typeof v.r === 'string' && v.r !== '' && v.r.length <= 64 &&
      typeof v.a === 'number' && isFinite(v.a) && v.a > 0);
  }

  // The ledger, or null when it is not exactly the shape this layer writes.
  function parseSlots(raw) {
    var o;
    if (typeof raw !== 'string' || raw === '' || raw.length > 600) return null;
    try { o = JSON.parse(raw); } catch (eJ) { return null; }
    if (!o || typeof o !== 'object' || o.v !== 1 || !isFingerprint(o.p) || !isFingerprint(o.s) ||
        typeof o.e !== 'number' || !isFinite(o.e) || !isSlot(o.N) || !isSlot(o.D)) return null;
    if (o.r !== undefined && !isFingerprint(o.r)) return null;
    return o;
  }

  function isBlank(v) { return v === null || v === undefined || v === ''; }

  // Before the lock: the ledger (if any) must be bound to this plan, Space and expiry and hold a
  // free slot; without a ledger, no TEST state may exist (it is kept as it is, never cleared).
  function twoKindRefusal(store, scope) {
    var raw, st, o;
    try { raw = store.getProperty(TEST_SLOTS_KEY); } catch (eR) { return 'CONFIG_UNREADABLE'; }
    if (isBlank(raw)) {
      try { st = store.getProperty(STATE_KEYS[0]); } catch (eS) { return 'CONFIG_UNREADABLE'; }
      return isBlank(st) ? null : 'TEST_TWO_KIND_STATE_PREEXISTS';
    }
    o = parseSlots(raw);
    if (o === null) return 'TEST_TWO_KIND_LEDGER_UNREADABLE';
    if (o.p !== scope.planFp || o.s !== scope.spaceFp || o.e !== scope.twoKindExp || (o.r || '') !== scope.roFp) return 'TEST_TWO_KIND_SCOPE_MISMATCH';
    if (o.N !== null && o.D !== null) return 'TEST_TWO_KIND_USED';
    return null;
  }

  function taipeiMinuteOfDay(ms) {
    var d = new Date(ms + TPE_OFFSET_MS);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  }

  // The in-lock claim handed to the wrapper (ad.slotGate). null = claimed and confirmed by a
  // read-back; any other value is the refusal code and the wrapper then writes nothing and sends 0.
  // Called only inside the scan's lock hold, after the core decided a send of kind N or D.
  function slotGate(store, scope) {
    return {
      claim: function (reservation, now) {
        var raw, st, o, back;
        if (!reservation || (reservation.kind !== 'N' && reservation.kind !== 'D') || typeof reservation.rid !== 'string' ||
            reservation.rid === '' || typeof now !== 'number' || !isFinite(now)) return 'RESERVATION_MISSING';
        if (now >= scope.twoKindExp) return 'TEST_TWO_KIND_EXPIRED';
        try { raw = store.getProperty(TEST_SLOTS_KEY); } catch (eR) { return 'TEST_TWO_KIND_LEDGER_UNREADABLE'; }
        if (isBlank(raw)) {
          try { st = store.getProperty(STATE_KEYS[0]); } catch (eS) { return 'TEST_TWO_KIND_LEDGER_UNREADABLE'; }
          if (!isBlank(st)) return 'TEST_TWO_KIND_STATE_PREEXISTS';
          o = { v: 1, p: scope.planFp, s: scope.spaceFp, e: scope.twoKindExp, N: null, D: null };
          if (scope.roFp !== '') o.r = scope.roFp;
        } else {
          o = parseSlots(raw);
          if (o === null) return 'TEST_TWO_KIND_LEDGER_UNREADABLE';
          if (o.p !== scope.planFp || o.s !== scope.spaceFp || o.e !== scope.twoKindExp || (o.r || '') !== scope.roFp) return 'TEST_TWO_KIND_SCOPE_MISMATCH';
        }
        if (o[reservation.kind] !== null) return 'TEST_TWO_KIND_SLOT_USED';
        if (reservation.kind === 'D' && o.N === null) return 'TEST_TWO_KIND_ORDER';
        if (reservation.kind === 'N') {
          var m = taipeiMinuteOfDay(now);
          if (m >= NEW_BLACKOUT_FROM_MIN && m < NEW_BLACKOUT_UNTIL_MIN) return 'TEST_TWO_KIND_NEW_BLACKOUT';
        }
        o[reservation.kind] = { r: reservation.rid, a: now };
        // RO off: exactly the H2E ledger shape; RO on: the RO fingerprint is bound as r.
        var next = o.r !== undefined ? JSON.stringify({ v: 1, p: o.p, s: o.s, e: o.e, r: o.r, N: o.N, D: o.D }) :
          JSON.stringify({ v: 1, p: o.p, s: o.s, e: o.e, N: o.N, D: o.D });
        try { writeOwnProperty(store, TEST_SLOTS_KEY, next); } catch (eW) { return 'TEST_TWO_KIND_LEDGER_WRITE_FAILED'; }
        try { back = store.getProperty(TEST_SLOTS_KEY); } catch (eB) { return 'TEST_TWO_KIND_LEDGER_WRITE_FAILED'; }
        return back === next ? null : 'TEST_TWO_KIND_LEDGER_WRITE_FAILED';
      }
    };
  }

  // The one property write of this file: the state keys (through propsAdapter) and the TEST slot
  // ledger (through slotGate) only.
  function writeOwnProperty(store, key, value) {
    if (WRITE_KEYS.indexOf(key) === -1) throw refusal('PROPERTY_WRITE_REFUSED');
    store.setProperty(key, value);
  }

  // null when the scan may go on; otherwise the refusal reason. A mode other than TEST / LIVE is
  // left to the wrapper, which refuses it without reading anything else.
  // scope: { planFp: '' }, filled with the designated plan's fingerprint when TEST may go on.
  function environmentRefusal(store, svc, wrapper, scope) {
    var mode;
    try { mode = store.getProperty(MODE_KEY); } catch (eMode) { return 'CONFIG_UNREADABLE'; }
    if (scope && typeof scope === 'object') scope.mode = mode;
    if (mode !== 'TEST' && mode !== 'LIVE') return null;
    var dbFp = boundDbFingerprint(svc);
    var env = dbFp === '' ? 'UNKNOWN' : (dbFp === PRODUCTION_DB_FP ? 'PRODUCTION' : 'NON_PRODUCTION');
    if (env === 'UNKNOWN') return 'ENVIRONMENT_UNKNOWN';
    if (mode === 'LIVE' && env !== 'PRODUCTION') return 'LIVE_OUTSIDE_PRODUCTION';
    if (mode === 'TEST' && env !== 'NON_PRODUCTION') return 'TEST_IN_PRODUCTION';
    if (mode === 'TEST') return testApprovalRefusal(store, svc, wrapper, dbFp, scope);
    return null;
  }

  // ---------------------------------------------------------------- adapters

  // R17-H2d: the wrapper reads the mode again. If it is no longer the mode the environment check
  // (and the TEST plan scope) was decided for, the read fails, so the wrapper stops before the lock
  // (CONFIG_UNREADABLE); modeWatch.changed lets scanWith name the cause MODE_CHANGED on the report.
  // A TEST scan can therefore never run without the scope.
  function propsAdapter(store, checkedMode, modeWatch) {
    return {
      getProperty: function (key) {
        var v = store.getProperty(key);
        if (key === MODE_KEY && v !== checkedMode) { modeWatch.changed = true; throw refusal('MODE_CHANGED'); }
        return v;
      },
      setProperty: function (key, value) {
        if (STATE_KEYS.indexOf(key) === -1) throw refusal('PROPERTY_WRITE_REFUSED');
        writeOwnProperty(store, key, value);
      }
    };
  }

  // A fresh script lock is asked for on every tryLock; release and hasLock use that same one.
  function lockAdapter(svc) {
    var current = null;
    return {
      tryLock: function (ms) {
        current = svc.LockService.getScriptLock();
        return current.tryLock(ms) === true;
      },
      releaseLock: function () { if (current) current.releaseLock(); },
      hasLock: function () { return current ? current.hasLock() === true : false; }
    };
  }

  function clockAdapter() {
    return { now: function () { return new Date().getTime(); } };
  }

  function workerIdFrom(svc) {
    return function () {
      var id = String(svc.Utilities.getUuid()).split('-').join('').slice(0, WORKER_ID_CHARS);
      if (!/^[0-9A-Za-z]{24}$/.test(id)) throw refusal('WORKER_ID_UNAVAILABLE');
      return id;
    };
  }

  function isList(x) { return Object.prototype.toString.call(x) === '[object Array]'; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // The plan id as the core reads it: trimmed text, or a finite number as text; anything else ''.
  function idText(v) {
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number' && isFinite(v)) return String(v);
    return '';
  }

  // R17-H2d: the header row plus only the rows whose plan id has the designated fingerprint. A
  // table without exactly one plan id column is refused (the wrapper reports PENDING_READ_FAILED);
  // it is never read as "nothing pending".
  function onlyPlan(svc, values, planFp) {
    if (!isList(values) || values.length < 1 || !isList(values[0])) throw refusal('PLAN_SCOPE_UNREADABLE');
    var header = values[0], col = -1, out = [header], cache = {}, i, j, row, id, key;
    for (j = 0; j < header.length; j++) {
      if (String(header[j] === null || header[j] === undefined ? '' : header[j]).trim() !== PLAN_ID_COLUMN) continue;
      if (col !== -1) throw refusal('PLAN_SCOPE_UNREADABLE');
      col = j;
    }
    if (col === -1) throw refusal('PLAN_SCOPE_UNREADABLE');
    for (i = 1; i < values.length; i++) {
      row = values[i];
      if (!isList(row)) throw refusal('PLAN_SCOPE_UNREADABLE');
      id = idText(row[col]);
      if (id === '') continue;
      // one hash per distinct id in a run (a plan has several rows over its life)
      key = '#' + id;
      if (!has(cache, key)) cache[key] = fingerprintOf(svc, id);
      if (cache[key] === planFp) out.push(row);
    }
    return out;
  }

  // Read only: getSheetByName + getDataRange + getValues. No write method exists here. planFp ''
  // (LIVE) hands over the whole range; a TEST fingerprint hands over only the designated plan.
  // R17-H2d review (defence in depth): a TEST scan without a scope gets NO rows, whatever allowed it
  // through; the wrapper reports PENDING_READ_FAILED.
  function sheetAdapter(svc, planFp, checkedMode) {
    return {
      readShippingPlans: function () {
        if (checkedMode === 'TEST' && planFp === '') throw refusal('PLAN_SCOPE_UNREADABLE');
        var ss = svc.SpreadsheetApp.getActiveSpreadsheet();
        if (!ss) throw refusal('SPREADSHEET_UNAVAILABLE');
        var sh = ss.getSheetByName(SHEET_NAME);
        if (!sh) throw refusal('SHEET_MISSING');
        var values = sh.getDataRange().getValues();
        return planFp !== '' ? onlyPlan(svc, values, planFp) : values;
      }
    };
  }

  function looksLikeTimeout(e) {
    var text = '';
    try { text = String(e && e.message !== undefined ? e.message : e); } catch (eText) { return false; }
    return /time(d)?[ -]?out/i.test(text);
  }

  // The fetch handed to the HTTP adapter: one service call, only with the safe options.
  function fetchFrom(svc) {
    return function (url, options) {
      if (!options || options.method !== 'post' || options.followRedirects !== false || options.muteHttpExceptions !== true ||
          options.validateHttpsCertificates === false || typeof options.contentType !== 'string' ||
          options.contentType.indexOf('application/json') !== 0) {
        throw refusal('FETCH_OPTIONS_REFUSED');
      }
      try {
        return svc.UrlFetchApp.fetch(url, options);
      } catch (eFetch) {
        var slow = looksLikeTimeout(eFetch);
        throw refusal(slow ? 'FETCH_TIMEOUT' : 'FETCH_EXCEPTION', slow);
      }
    };
  }

  // ---------------------------------------------------------------- the answer

  // A text field: a code word from the fixed list, '' or absent (null); anything else is REDACTED.
  function codeOf(v) {
    if (v === null || v === undefined) return null;
    if (v === '') return '';
    if (typeof v === 'string' && CODES.indexOf(v) !== -1) return v;
    return 'REDACTED';
  }

  // A count: a whole number from 0 to COUNT_MAX, or absent (null). A larger number could be an id.
  function countOf(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0 && v <= COUNT_MAX) return v;
    return 'REDACTED';
  }

  function flagOf(v) {
    if (v === null || v === undefined) return null;
    return typeof v === 'boolean' ? v : 'REDACTED';
  }

  function fieldValue(k, v) {
    if (k === 'degraded') {
      if (v === null || v === undefined || v === false) return null;
      return (v === true || typeof v === 'object') ? true : 'REDACTED';    // the details are not copied
    }
    if (k === 'lockReleaseFailed') return flagOf(v);
    if (COUNT_FIELDS.indexOf(k) !== -1) return countOf(v);
    return codeOf(v);
  }

  // Copies only the known fields of the wrapper's report, each reduced to a code word, a bounded
  // count or a flag.
  function cleanReport(rep) {
    var out = { layer: 'NATIVE', enabled: true }, i, k;
    var src = (rep && typeof rep === 'object') ? rep : {};
    for (i = 0; i < REPORT_KEYS.length; i++) {
      k = REPORT_KEYS[i];
      out[k] = fieldValue(k, src[k]);
    }
    return out;
  }

  // ---------------------------------------------------------------- the report line (R11)

  function lineValue(v) {
    if (v === null || v === undefined || v === '') return '-';
    if (v === true) return '1';
    if (v === false) return '0';
    return String(v);       // a code word, REDACTED or a bounded count: fieldValue made sure
  }

  // The run time, UTC to the second. Not an id; nothing about the target is in it.
  function stamp() {
    try {
      var d = new Date(), t = d.getTime();
      if (typeof t !== 'number' || !isFinite(t)) return '-';
      return d.toISOString().slice(0, 19) + 'Z';
    } catch (eTime) { return '-'; }
  }

  // One line of fixed keys. Every value passes the same filter as the answer, again, so a report
  // built anywhere can be written safely.
  function reportLine(rep) {
    var src = (rep && typeof rep === 'object') ? rep : {};
    var parts = [LINE_PREFIX, 'v=1', 'at=' + stamp(), 'layer=NATIVE', 'enabled=' + lineValue(flagOf(src.enabled))], i, k;
    for (i = 4; i < LINE_KEYS.length; i++) {
      k = LINE_KEYS[i];
      parts.push(k + '=' + lineValue(fieldValue(k, src[k])));
    }
    return parts.join(' ');
  }

  // The only place anything is written to a log: the one fixed line. A missing or failing log
  // service is ignored; the answer is the same.
  function emit(line) {
    try { console.log(line); } catch (eLog) { return; }
  }

  // ---------------------------------------------------------------- the scan

  // svc: the Apps Script globals (PropertiesService, LockService, SpreadsheetApp, UrlFetchApp,
  // Utilities); mods: the three sibling candidates { core, wrapper, http }.
  function scanWith(svc, mods) {
    var store;
    try { store = svc.PropertiesService.getScriptProperties(); } catch (eStore) { return stopped('DISABLED', 'SWITCH_UNREADABLE'); }
    var sw = switchState(store);
    if (sw === 'UNREADABLE') return stopped('DISABLED', 'SWITCH_UNREADABLE');
    if (sw !== 'ON') return stopped('DISABLED', 'MASTER_SWITCH_OFF');

    if (!mods || !mods.core || !mods.wrapper || !mods.http ||
        typeof mods.wrapper.runScan !== 'function' || typeof mods.http.create !== 'function') {
      return stopped('NOT_CONFIGURED', 'CANDIDATE_FILES_MISSING');
    }
    var scope = { planFp: '', oneSend: false, spaceFp: '', twoKind: false, twoKindExp: 0, ro: false, roFp: '' };
    var modeWatch = { changed: false };
    var wrongEnv = environmentRefusal(store, svc, mods.wrapper, scope);
    if (wrongEnv === null && scope.mode === 'LIVE') wrongEnv = roScopeRefusal(store, scope, 'LIVE');
    if (wrongEnv !== null) {
      var w = stopped('WRONG_ENVIRONMENT', wrongEnv);
      w.enabled = true;
      return w;
    }
    var rep;
    try {
      var ad = {
        props: propsAdapter(store, scope.mode, modeWatch),
        lock: lockAdapter(svc),
        clock: clockAdapter(),
        newWorkerId: workerIdFrom(svc),
        sheet: withRequestOrders(sheetAdapter(svc, scope.planFp, scope.mode), svc, scope),
        http: mods.http.create(fetchFrom(svc), mods.wrapper.webhookSpace),
        oneSend: scope.oneSend === true,
        slotGate: (scope.twoKind === true && scope.mode === 'TEST') ? slotGate(store, scope) : null
      };
      rep = mods.wrapper.runScan(mods.core, ad);
      if (modeWatch.changed === true) rep.reason = 'MODE_CHANGED';
    } catch (eAny) {
      var r = stopped('INTERNAL_ERROR', 'NATIVE');
      r.enabled = true;
      return r;
    }
    return cleanReport(rep);
  }

  function globalServices() {
    return {
      PropertiesService: typeof PropertiesService !== 'undefined' ? PropertiesService : null,
      LockService: typeof LockService !== 'undefined' ? LockService : null,
      SpreadsheetApp: typeof SpreadsheetApp !== 'undefined' ? SpreadsheetApp : null,
      UrlFetchApp: typeof UrlFetchApp !== 'undefined' ? UrlFetchApp : null,
      Utilities: typeof Utilities !== 'undefined' ? Utilities : null
    };
  }

  function globalModules() {
    return {
      core: typeof KMChatApprovalCooldown !== 'undefined' ? KMChatApprovalCooldown : null,
      wrapper: typeof KMChatApprovalWrapper !== 'undefined' ? KMChatApprovalWrapper : null,
      http: typeof KMChatApprovalHttpAdapter !== 'undefined' ? KMChatApprovalHttpAdapter : null
    };
  }

  function scan() {
    return scanWith(globalServices(), globalModules());
  }

  // R11: the scan, then its one report line. Takes nothing: the services, the sibling modules,
  // the switch, the configuration, the Space isolation, the lock, the reservation and the
  // unknown-is-never-resent rule all come from the scan exactly as they do without this.
  function run() {
    var rep;
    try { rep = scan(); } catch (eRun) { rep = stopped('INTERNAL_ERROR', 'RUN'); }
    emit(reportLine(rep));
    return rep;
  }

  // ---------------------------------------------------------------- REV20 read-only preview

  // Answers, for the designated TEST plan and the designated TEST Request Order only: would the
  // notifier count it as Pending right now? It reuses the notifier's own pieces, not copies: the
  // TEST plan / RO scope (testPlanScopeRefusal, roScopeRefusal), the scoped readers (sheetAdapter,
  // withRequestOrders), the wrapper's pendingRows / roPendingRows and the core's roundIdentity
  // (child rule). It never reads the state, the slot ledger, a webhook or a mention; it takes no
  // lock, makes no HTTP call and writes no property, sheet or trigger. The scan's housekeeping (a
  // stale attempt read as unknown, forgetting rounds, the revision) is the core's decide step inside
  // the locked scan, which writes; the preview never calls it.
  //
  // Its own code words live in PREVIEW_CODES, not in CODES: the scan's report filter is unchanged,
  // so a scan report still shows REDACTED for any of these words.
  var PREVIEW_CODES = ['CHILD', 'COMPLETED', 'NOT_FOUND', 'NOT_PENDING', 'PENDING', 'PREVIEW', 'PREVIEW_TEST_ONLY', 'RO_OFF'];
  var PREVIEW_STATUS_WORDS = ['pending_approval', 'approved', 'draft', 'cancelled', 'rejected', 'completed', 'submitted'];

  // A preview text field: a scan code word, a preview code word or '' ; anything else is REDACTED.
  function previewCode(v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v !== 'string') return 'REDACTED';
    return (PREVIEW_CODES.indexOf(v) !== -1 || CODES.indexOf(v) !== -1) ? v : 'REDACTED';
  }

  function previewNone(reason) { return { eligible: false, reason: reason, status: '' }; }

  // An allow-listed status word of the designated row, or 'other'; never the cell text itself.
  function previewStatus(values, column, alternate) {
    var header = values[0], col = -1, alt = -1, j, name, row, v;
    for (j = 0; j < header.length; j++) {
      name = String(header[j] === null || header[j] === undefined ? '' : header[j]).trim();
      if (name === column && col === -1) col = j;
      if (alternate !== '' && name === alternate && alt === -1) alt = j;
    }
    row = values[values.length - 1];
    v = col === -1 ? '' : String(row[col] === null || row[col] === undefined ? '' : row[col]).trim();
    if (v === '' && alt !== -1) v = String(row[alt] === null || row[alt] === undefined ? '' : row[alt]).trim();
    if (v === '') return '';
    return PREVIEW_STATUS_WORDS.indexOf(v) !== -1 ? v : 'other';
  }

  // pendingAside: the reason when the row still says pending_approval but the shared reader does
  // not count it (a Shipping Plan with completed_at set: COMPLETED).
  function previewEntity(read, pick, core, column, alternate, pendingAside) {
    var values, picked, i, r, child = false, status;
    try { values = read(); } catch (eRead) {
      return previewNone(previewCode(eRead && eRead.kmCode) || 'READ_FAILED');
    }
    picked = pick(values);
    if (!picked || picked.ok !== true) return previewNone(previewCode(picked && picked.reason) || 'PENDING_UNREADABLE');
    if (values.length < 2) return previewNone('NOT_FOUND');
    for (i = 0; i < picked.rows.length; i++) {
      r = core.roundIdentity(picked.rows[i]);
      if (!r.ok) continue;
      if (r.isChild) { child = true; continue; }
      return { eligible: true, reason: 'PENDING', status: 'pending_approval' };
    }
    status = previewStatus(values, column, alternate);
    if (child) return { eligible: false, reason: 'CHILD', status: status };
    return { eligible: false, reason: status === 'pending_approval' ? pendingAside : 'NOT_PENDING', status: status };
  }

  function previewWith(svc, mods) {
    var out = { enabled: 'UNREADABLE', mode: 'OFF', observedAt: stamp(), outcome: 'WRONG_ENVIRONMENT', reason: '', sp: previewNone(''), ro: previewNone('') };
    var store, mode, dbFp, approvedDb, refused;
    try { store = svc.PropertiesService.getScriptProperties(); } catch (eStore) { out.reason = 'CONFIG_UNREADABLE'; return out; }
    out.enabled = switchState(store);
    try { mode = store.getProperty(MODE_KEY); } catch (eCfg) { out.reason = 'CONFIG_UNREADABLE'; return out; }
    if (mode === 'TEST' || mode === 'LIVE') out.mode = mode;
    if (mode !== 'TEST') { out.reason = 'PREVIEW_TEST_ONLY'; return out; }
    dbFp = boundDbFingerprint(svc);
    if (dbFp === '') { out.reason = 'ENVIRONMENT_UNKNOWN'; return out; }
    if (dbFp === PRODUCTION_DB_FP) { out.reason = 'TEST_IN_PRODUCTION'; return out; }
    try { approvedDb = store.getProperty(TEST_DB_FP_KEY); } catch (eDb) { out.reason = 'CONFIG_UNREADABLE'; return out; }
    if (!isFingerprint(approvedDb)) { out.reason = 'TEST_APPROVAL_UNSET'; return out; }
    if (dbFp !== approvedDb) { out.reason = 'TEST_DB_NOT_APPROVED'; return out; }
    var scope = { planFp: '', ro: false, roFp: '', mode: 'TEST' };    // no twoKind: the slot ledger is never read
    refused = testPlanScopeRefusal(store, scope);
    if (refused !== null) { out.reason = refused; return out; }
    if (!mods || !mods.core || !mods.wrapper || typeof mods.core.roundIdentity !== 'function' ||
        typeof mods.wrapper.pendingRows !== 'function' || typeof mods.wrapper.roPendingRows !== 'function') {
      out.outcome = 'NOT_CONFIGURED'; out.reason = 'CANDIDATE_FILES_MISSING'; return out;
    }
    var reader = withRequestOrders(sheetAdapter(svc, scope.planFp, 'TEST'), svc, scope);
    out.outcome = 'OK';
    out.sp = previewEntity(reader.readShippingPlans, mods.wrapper.pendingRows, mods.core, 'status', '', 'COMPLETED');
    out.ro = scope.ro === true ?
      previewEntity(reader.readRequestOrders, mods.wrapper.roPendingRows, mods.core, 'request_status', 'status', 'NOT_PENDING') : previewNone('RO_OFF');
    return out;
  }

  function previewLine(p) {
    var parts = ['KM_CHAT_APPROVAL_PREVIEW', 'v=1', 'at=' + lineValue(p.observedAt), 'enabled=' + lineValue(previewCode(p.enabled)),
      'mode=' + lineValue(previewCode(p.mode)), 'outcome=' + lineValue(previewCode(p.outcome)), 'reason=' + lineValue(previewCode(p.reason))];
    [['sp', p.sp], ['ro', p.ro]].forEach(function (e) {
      parts.push(e[0] + '=' + lineValue(e[1].eligible === true), e[0] + 'Reason=' + lineValue(previewCode(e[1].reason)),
        e[0] + 'Status=' + lineValue(PREVIEW_STATUS_WORDS.concat(['other']).indexOf(e[1].status) !== -1 ? e[1].status : ''));
    });
    return parts.join(' ');
  }

  // The preview, then its one log line. Never the scan, never a send.
  function preview() {
    var p;
    try { p = previewWith(globalServices(), globalModules()); } catch (ePrev) {
      p = { enabled: 'UNREADABLE', mode: 'OFF', observedAt: stamp(), outcome: 'INTERNAL_ERROR', reason: 'PREVIEW', sp: previewNone(''), ro: previewNone('') };
    }
    emit(previewLine(p));
    return p;
  }

  return {
    ENABLED_KEY: ENABLED_KEY,
    ENABLED_VALUE: ENABLED_VALUE,
    SHEET_NAME: SHEET_NAME,
    STATE_KEYS: STATE_KEYS.slice(),
    CODES: CODES.slice(),
    PREVIEW_CODES: PREVIEW_CODES.slice(),
    LINE_KEYS: LINE_KEYS.slice(),
    reportLine: reportLine,
    scanWith: scanWith,
    scan: scan,
    run: run,
    preview: preview
  };
})();

// The silent scan. Private (trailing underscore): a client page cannot reach it with a browser
// call (public documentation; NOT VERIFIED on the real project). Writes no log line.
function kmChatApprovalNativeScan_() {
  return KMChatApprovalNative.scan();
}

// R11: the ONE public entry, for a manual run from the editor and, later, as the target of a time
// trigger (no trigger is created by anything in this repository; creating one needs its own
// approval). It declares no parameter and passes none on: whatever a caller hands it (a trigger
// event or anything else) is ignored. It writes one fixed report line of code words and counts.
// Public means: shown in the editor's function list, selectable as a trigger, and callable by a
// browser call from any client page that the SAME project serves. No such page and no router
// action names it in this repository; the real project and its deployments are NOT VERIFIED.
function kmChatApprovalReminderRun() {
  return KMChatApprovalNative.run();
}

// REV20: the READ-ONLY eligibility preview, for a manual run from the editor during a TEST. It
// declares no parameter, sends nothing, takes no lock and writes no property, sheet or trigger;
// it writes one fixed log line (KM_CHAT_APPROVAL_PREVIEW) of code words and allow-listed status
// words. TEST mode on the approved Sandbox database only. No trigger may ever name it.
function kmChatApprovalPreview() {
  return KMChatApprovalNative.preview();
}

if (typeof module !== 'undefined' && module.exports) { module.exports = KMChatApprovalNative; }
