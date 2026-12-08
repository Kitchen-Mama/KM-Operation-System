/*
 * 86_chat_approval_notifier.gs - Shipping Plan approval reminder for Google Chat (CHAT-E2E, package H).
 *
 * GENERATED. Do not edit here. Source: the four candidate files named below, unchanged, in this
 * order; rebuild with: node assets/tools/build-chat-approval-notifier-gs.cjs --write
 *
 * DEFAULT OFF. Nothing runs unless Script Property KM_CHAT_APPROVAL_ENABLED is exactly ENABLED and
 * KM_CHAT_APPROVAL_MODE is TEST or LIVE with that mode fully configured. LIVE runs only on the
 * Production database. TEST runs only on the approved Sandbox database towards the approved TEST
 * Space (operator-filled KM_CHAT_APPROVAL_TEST_DB_FP / KM_CHAT_APPROVAL_TEST_SPACE_FP), and counts
 * only the one designated plan (KM_CHAT_APPROVAL_TEST_PLAN_FP). Entry:
 * kmChatApprovalReminderRun (no parameter); nothing in this project calls it and this file creates
 * no trigger. It reads the shipping_plans sheet (and request_orders only when
 * KM_CHAT_APPROVAL_RO_ENABLED is ENABLED; TEST: only KM_CHAT_APPROVAL_TEST_RO_FP), writes only KM_CHATN_TEST_STATE or
 * KM_CHATN_LIVE_STATE (and, only under the TEST limit ONE_EACH_KIND, the TEST slot ledger
 * KM_CHATN_TEST_SLOTS), and makes at most one outbound call per run, outside the script lock. The
 * Shipping Plan Submit path does not call it, so a Chat failure never changes a Submit.
 */
var KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_ = 'CHAT-APPROVAL-NOTIFIER-20261208-RO6';

// ===== BEGIN assets/specs/candidates/chat-approval/chat-approval-cooldown-core.js =====
/*
 * Chat approval notifier - cooldown core (R4 CANDIDATE, pure functions only).
 *
 * STATUS: candidate. This file is not loaded by any page, router, bundle or Apps Script project.
 * It has no caller. It sends nothing, reads nothing and stores nothing by itself.
 *
 * What it is: the decision logic for "tell the approver, in one Chat Space, that Shipping Plans
 * are waiting for approval", under the Owner's policy:
 *   - one 3-hour cooldown shared by the whole Space (not per plan);
 *   - a plan that stays pending is reminded only at the daily 10:00 Asia/Taipei scan;
 *   - the daily reminder also obeys the cooldown and is not made up later the same day;
 *   - new pending plans arriving inside the cooldown accumulate and are not marked notified;
 *   - no table: the whole state is ONE bounded string per mode.
 *
 * What R4 changed against R3 (review of 2026-11-30):
 *   - OVER CAPACITY. More plans pending than can be remembered no longer makes the extra ones
 *     "new" every 3 hours. A message that counted every pending plan leaves a watermark (the time
 *     of its snapshot). A plan that is not individually remembered is new only when it was
 *     submitted after that watermark. Every answer given in that condition says health=DEGRADED.
 *   - SNAPSHOT ORDER. The pending rows come in as a stamped snapshot { takenAt, stateRev, rows }.
 *     A snapshot that is older than the last one applied, that was paired with another revision
 *     of the state, or that is more than a minute old is refused (SNAPSHOT_STALE): no send, no
 *     state change.
 *   - GRANULARITY. One unit = one plan the Review page can approve. A row whose
 *     parent_shipping_plan_id names ANOTHER plan is a child of a Combined Parent; the server
 *     refuses to approve it on its own, so it is neither counted nor listed.
 *   - UNREADABLE STATE stays fail-closed. diagnoseState() gives a description without content;
 *     recoveryState() builds the value an approved manual restore writes. It starts a full
 *     cooldown, so the risk "a message may have gone out just before" is kept.
 *   - ROUND IDENTITY is the first 72 bits of SHA-256 of [plan id, plan version, submitted_at].
 *   - REV19 ENTITY NAMESPACE. A row may carry entity 'RO' (a Request Order Pending Approval, read by
 *     the wrapper from request_orders): its round is [RO, id, version, submitted_at]. A Shipping Plan
 *     row (no entity) keeps its three-part key byte for byte, so existing state keeps its meaning;
 *     the arity differs, so no SP id can equal an RO round. Both share the one Space cooldown, the
 *     daily reminder and the state; a message names the entities it counts.
 *
 * Rules this file keeps:
 *   - No SpreadsheetApp, PropertiesService, UrlFetchApp, LockService, no clock read, no time zone
 *     library. Time comes in as epoch milliseconds. Taipei wall-clock is fixed UTC+8 arithmetic
 *     (Taiwan has no daylight saving time).
 *   - State comes in and goes out as a plain string. "No state" means "nothing was notified yet",
 *     never "already sent". An unreadable state is its own answer and never sends.
 *   - It never receives the webhook address: only a boolean saying one is configured.
 *   - Plain ES5 so the same text can later run in Apps Script and in Node.
 *   - The state is REMINDER state. It is not an audit record of what was sent.
 */
var KMChatApprovalCooldown = (function () {
  'use strict';

  var HOUR_MS = 3600000;
  var DAY_MS = 86400000;
  var COOLDOWN_MS = 3 * HOUR_MS;          // shared by the whole Space
  var TAIPEI_OFFSET_MS = 8 * HOUR_MS;     // fixed: Taiwan has no DST
  var DAILY_HOUR = 10;                    // the daily window is [10:00, 11:00) Taipei
  var STALE_ATTEMPT_MS = 15 * 60000;      // longer than one Apps Script execution
  var FUTURE_TOLERANCE_MS = 5 * 60000;
  var COVERED_CAP = 200;                  // round digests remembered, c + a together
  var MAX_STATE_CHARS = 4000;             // well under the per-value limit of a Script Property
  var LIST_CAP = 10;                      // plan numbers listed in one message
  var PLAN_NO_MAX = 40;
  var SNAPSHOT_MAX_AGE_MS = 60000;        // a snapshot older than this is not decided on
  var SNAPSHOT_ROWS_MAX = 5000;           // more rows than this is a wrong read, not a backlog
  var WATERMARK_MARGIN_MS = 120000;       // submitted_at has 1 s precision and another clock
  var STATE_KEYS = 'a,at,c,dd,ha,hw,k,m,o,rid,sn,sr,v';

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function isArray(x) { return Object.prototype.toString.call(x) === '[object Array]'; }

  // ---------------------------------------------------------------- configuration gate

  // config = { mode, webhookPresent, mentionUserId, siteUrl }. Only `mode` is looked at unless the
  // mode is TEST or LIVE, so an OFF or absent mode reads nothing else.
  function gate(config) {
    var mode = config && typeof config.mode === 'string' ? config.mode : '';
    if (mode !== 'TEST' && mode !== 'LIVE') {
      return { action: 'OFF', reason: (mode === '' || mode === 'OFF') ? 'MODE_OFF_OR_ABSENT' : 'MODE_UNRECOGNISED' };
    }
    if (config.webhookPresent !== true) return { action: 'NOT_CONFIGURED', reason: 'WEBHOOK_MISSING' };
    var id = config.mentionUserId;
    if (typeof id !== 'string' || id === '') return { action: 'NOT_CONFIGURED', reason: 'MENTION_ID_MISSING' };
    if (!/^[0-9]{5,30}$/.test(id)) return { action: 'NOT_CONFIGURED', reason: 'MENTION_ID_MALFORMED' };
    return { action: 'READY', reason: '' };
  }

  // ---------------------------------------------------------------- time (fixed UTC+8)

  function two(n) { return (n < 10 ? '0' : '') + n; }

  function taipeiDay(nowMs) {
    var d = new Date(nowMs + TAIPEI_OFFSET_MS);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }

  function dailyWindowStart(nowMs) {
    return Math.floor((nowMs + TAIPEI_OFFSET_MS) / DAY_MS) * DAY_MS + DAILY_HOUR * HOUR_MS - TAIPEI_OFFSET_MS;
  }

  function inDailyWindow(nowMs) {
    var start = dailyWindowStart(nowMs);
    return nowMs >= start && nowMs < start + HOUR_MS;
  }

  function cooldownActive(lastAt, nowMs) {
    return nowMs - lastAt < COOLDOWN_MS;
  }

  // ---------------------------------------------------------------- SHA-256 (plain ES5)

  var SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function utf8Bytes(str) {
    var out = [], i, c, d;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        d = str.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
      }
      if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;       // a lone surrogate, as an encoder writes it
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  // Returns the 32 digest bytes.
  function sha256(bytes) {
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = bytes.length, msg = bytes.slice(), w = [], i, j;
    var a, b, c, d, e, f, g, hh, s0, s1, t1, t2;
    msg.push(0x80);
    while (msg.length % 64 !== 56) msg.push(0);
    var hi = Math.floor(len / 0x20000000), lo = (len * 8) % 4294967296;
    msg.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
    msg.push(Math.floor(lo / 16777216) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    for (i = 0; i < msg.length; i += 64) {
      for (j = 0; j < 16; j++) w[j] = (msg[i + 4 * j] << 24) | (msg[i + 4 * j + 1] << 16) | (msg[i + 4 * j + 2] << 8) | msg[i + 4 * j + 3];
      for (j = 16; j < 64; j++) {
        s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      a = h[0]; b = h[1]; c = h[2]; d = h[3]; e = h[4]; f = h[5]; g = h[6]; hh = h[7];
      for (j = 0; j < 64; j++) {
        t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[j] + w[j]) | 0;
        t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    var out = [];
    for (i = 0; i < 8; i++) out.push((h[i] >>> 24) & 255, (h[i] >>> 16) & 255, (h[i] >>> 8) & 255, h[i] & 255);
    return out;
  }

  // The first 72 bits of SHA-256 of the text, as 12 characters of the URL-safe base64 alphabet.
  function digest72(text) {
    var by = sha256(utf8Bytes(text)), s = '', i, n;
    for (i = 0; i < 9; i += 3) {
      n = (by[i] << 16) | (by[i + 1] << 8) | by[i + 2];
      s += B64URL.charAt((n >>> 18) & 63) + B64URL.charAt((n >>> 12) & 63) + B64URL.charAt((n >>> 6) & 63) + B64URL.charAt(n & 63);
    }
    return s;
  }

  // ---------------------------------------------------------------- round identity

  function scalarText(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v.replace(/^\s+|\s+$/g, '');
    if (typeof v === 'number') return isFinite(v) ? String(v) : '';
    if (typeof v === 'object' && typeof v.getTime === 'function') {
      var t = v.getTime();
      return isFinite(t) ? 'T' + t : '';
    }
    return '';
  }

  // submitted_at as epoch milliseconds, or null when it cannot be read as a time. The handler
  // writes 'yyyy-MM-dd HH:mm:ss' in the script time zone (Asia/Taipei); a sheet may hand the
  // same cell back as a date value.
  function submittedMs(v) {
    if (v !== null && typeof v === 'object' && typeof v.getTime === 'function') {
      var t = v.getTime();
      return isFinite(t) ? t : null;
    }
    if (typeof v !== 'string') return null;
    var m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})[ T]([0-9]{2}):([0-9]{2}):([0-9]{2})$/.exec(v.replace(/^\s+|\s+$/g, ''));
    if (!m) return null;
    var hh = parseInt(m[4], 10), mi = parseInt(m[5], 10), ss = parseInt(m[6], 10);
    if (hh > 23 || mi > 59 || ss > 59) return null;
    var dayStart = Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)) - TAIPEI_OFFSET_MS;
    if (!isFinite(dayStart) || taipeiDay(dayStart) !== m[1] + '-' + m[2] + '-' + m[3]) return null;
    return dayStart + hh * HOUR_MS + mi * 60000 + ss * 1000;
  }

  // One approval round = plan id + plan version + submitted_at. A resubmit after a rejection gets
  // a higher plan_version and a new submitted_at, so it is a new round.
  //
  // isChild mirrors the server's own guard: a row whose parent_shipping_plan_id is not blank and
  // is not its own id cannot be submitted, approved or cancelled by itself. Such a row is not a
  // unit the approver can act on.
  function roundIdentity(row) {
    if (!row || typeof row !== 'object') return { ok: false, reason: 'ROW_NOT_AN_OBJECT' };
    var entity = row.entity === undefined ? 'SP' : (row.entity === 'RO' ? 'RO' : '');
    if (entity === '') return { ok: false, reason: 'ENTITY_UNKNOWN' };
    var id = scalarText(row.shipping_plan_id);
    if (id === '') return { ok: false, reason: 'PLAN_ID_BLANK' };
    var n = parseFloat(scalarText(row.plan_version));
    var ver = (isFinite(n) && n > 0) ? String(n) : '1';
    var sub = scalarText(row.submitted_at);
    var parent = scalarText(row.parent_shipping_plan_id);
    // A Request Order is approved on its own (no Combined Parent): never a child.
    var key = entity === 'RO' ? JSON.stringify(['RO', id, ver, sub]) : JSON.stringify([id, ver, sub]);
    return {
      ok: true, key: key, digest: digest72(key), planId: id, planNo: scalarText(row.shipping_plan_no), entity: entity,
      submittedAt: sub, submittedMs: submittedMs(row.submitted_at), isChild: entity === 'SP' && parent !== '' && parent !== id
    };
  }

  // ---------------------------------------------------------------- state: parse / serialise

  // The stored value:
  //   {"v":2,"m":"TEST","at":<ms>,"k":"N"|"D","o":"A"|"OK"|"REJ"|"RL"|"NS"|"UNK","rid":"...",
  //    "dd":"YYYY-MM-DD"|"","c":[digests],"a":[digests],"sr":<n>,"sn":<ms>,"hw":<ms>,"ha":<ms>}
  //   at  = time of the last reservation (the cooldown runs from here, whatever the outcome)
  //   k   = kind of that reservation, N new / D daily
  //   o   = its outcome, A = attempting (no outcome stored yet), NS = given up before any HTTP
  //         call (R6; an R4/R5 reader refuses this value as unreadable - fail closed)
  //   dd  = Taipei day of the last daily reservation
  //   c   = rounds counted by a message the Chat API accepted or whose outcome is unknown
  //   a   = rounds counted by the attempt in flight; they join c only on OK / unknown
  //   sr  = state revision: +1 on every stored change
  //   sn  = takenAt of the last snapshot whose decision was stored
  //   hw  = watermark, 0 when none: a message that was accepted (or whose outcome is unknown)
  //         counted every plan pending in its snapshot of this time, and not all of them fit in c
  //   ha  = the same for the attempt in flight; it becomes hw only on OK / unknown
  function unreadable(reason) { return { status: 'UNREADABLE', reason: reason, state: null }; }

  function parseState(raw, mode) {
    if (raw === null || raw === undefined || raw === '') return { status: 'ABSENT', reason: '', state: null };
    if (typeof raw !== 'string') return unreadable('NOT_A_STRING');
    if (raw.length > MAX_STATE_CHARS) return unreadable('OVERSIZED');
    var o;
    try { o = JSON.parse(raw); } catch (e) { return unreadable('NOT_JSON'); }
    if (!o || typeof o !== 'object' || isArray(o)) return unreadable('NOT_AN_OBJECT');
    var keys = [], k;
    for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) keys.push(k);
    if (keys.sort().join(',') !== STATE_KEYS) return unreadable('FIELDS');
    if (o.v !== 2) return unreadable('VERSION');
    if (o.m !== 'TEST' && o.m !== 'LIVE') return unreadable('MODE_FIELD');
    if (o.m !== mode) return unreadable('WRONG_MODE');
    if (!isInt(o.at) || o.at <= 0) return unreadable('STAMP');
    if (o.k !== 'N' && o.k !== 'D') return unreadable('KIND');
    if (o.o !== 'A' && o.o !== 'OK' && o.o !== 'REJ' && o.o !== 'RL' && o.o !== 'NS' && o.o !== 'UNK') return unreadable('OUTCOME');
    if (typeof o.rid !== 'string' || !/^[0-9a-z]{1,12}-[0-9A-Za-z]{1,24}$/.test(o.rid)) return unreadable('RESERVATION_ID');
    if (typeof o.dd !== 'string') return unreadable('DAILY_DAY');
    if (o.dd !== '' && (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(o.dd) || o.dd > taipeiDay(o.at))) return unreadable('DAILY_DAY');
    if (!isArray(o.c) || !isArray(o.a)) return unreadable('SETS');
    if (o.c.length + o.a.length > COVERED_CAP) return unreadable('SET_OVER_CAP');
    if (o.o !== 'A' && o.a.length !== 0) return unreadable('SETS');
    var seen = {}, all = o.c.concat(o.a), i;
    for (i = 0; i < all.length; i++) {
      if (typeof all[i] !== 'string' || !/^[A-Za-z0-9_\-]{12}$/.test(all[i])) return unreadable('SET_MEMBER');
      if (seen[all[i]] === 1) return unreadable('SET_DUPLICATE');
      seen[all[i]] = 1;
    }
    if (!isInt(o.sr) || o.sr < 1) return unreadable('REVISION');
    if (!isInt(o.sn) || o.sn <= 0 || o.sn < o.at - SNAPSHOT_MAX_AGE_MS) return unreadable('SNAPSHOT_STAMP');
    if (!isInt(o.hw) || o.hw < 0 || o.hw > o.at) return unreadable('WATERMARK');
    if (!isInt(o.ha) || o.ha < 0 || o.ha > o.at) return unreadable('WATERMARK');
    if (o.o !== 'A' && o.ha !== 0) return unreadable('WATERMARK');
    return {
      status: 'OK', reason: '',
      state: { v: 2, m: o.m, at: o.at, k: o.k, o: o.o, rid: o.rid, dd: o.dd, c: o.c.slice(), a: o.a.slice(), sr: o.sr, sn: o.sn, hw: o.hw, ha: o.ha }
    };
  }

  // Never returns a string that parseState would refuse.
  function serialiseState(st) {
    var raw;
    try {
      raw = JSON.stringify({ v: st.v, m: st.m, at: st.at, k: st.k, o: st.o, rid: st.rid, dd: st.dd, c: st.c, a: st.a, sr: st.sr, sn: st.sn, hw: st.hw, ha: st.ha });
    } catch (e) { return { ok: false, reason: 'NOT_SERIALISABLE', raw: null }; }
    var back = parseState(raw, st.m);
    if (back.status !== 'OK') return { ok: false, reason: back.reason || 'EMPTY', raw: null };
    return { ok: true, reason: '', raw: raw };
  }

  // ---------------------------------------------------------------- decide

  function plain(action, reason) {
    return {
      action: action, reason: reason || '', send: false, store: false, stateRaw: null,
      reservation: null, summary: null, pendingCount: 0, newCount: 0, invalidRows: 0,
      childRows: 0, duplicateRows: 0, health: 'OK', degraded: null
    };
  }

  function byAge(x, y) {
    if (x.submittedAt < y.submittedAt) return -1;
    if (x.submittedAt > y.submittedAt) return 1;
    if (x.planId < y.planId) return -1;
    if (x.planId > y.planId) return 1;
    return x.key < y.key ? -1 : (x.key > y.key ? 1 : 0);
  }

  // The snapshot must be stamped by the caller: { takenAt, stateRev, rows }.
  //   takenAt   the caller's clock when it read the pending rows
  //   stateRev  the `sr` of the state string it read BEFORE reading the rows (0 when no state)
  // Returns '' when the snapshot may be decided on, else the reason it is refused.
  function snapshotRefusal(snapshot, st, now) {
    if (!isInt(snapshot.takenAt) || snapshot.takenAt <= 0) return 'TAKEN_AT_INVALID';
    if (snapshot.takenAt > now) return 'TAKEN_AFTER_NOW';
    if (now - snapshot.takenAt > SNAPSHOT_MAX_AGE_MS) return 'TOO_OLD';
    if (snapshot.stateRev !== (st ? st.sr : 0)) return 'STATE_REVISION_MISMATCH';
    if (st && snapshot.takenAt < st.sn) return 'OLDER_THAN_APPLIED';
    return '';
  }

  // now          epoch milliseconds, supplied by the caller
  // config       { mode, webhookPresent, mentionUserId, siteUrl }
  // snapshot     { takenAt, stateRev, rows }: rows = the plans whose status is pending approval
  //              (the caller's read must have succeeded; a failed read must not be passed in as
  //              an empty list). Each row: shipping_plan_id, parent_shipping_plan_id,
  //              plan_version, submitted_at, shipping_plan_no.
  // stateRaw     the stored state string of THIS mode, or null when there is none
  // workerId     short random token of this execution, [0-9A-Za-z]{1,24}
  //
  // Answer: { action, reason, send, store, stateRaw, reservation, summary, health, degraded, ... }.
  //   store=true  -> the caller writes stateRaw (under its short lock).
  //   send=true   -> the caller may call the Chat API only AFTER it stored stateRaw and
  //                  confirmStored() on a fresh read answered true.
  //   health      'OK' or 'DEGRADED'. DEGRADED = more plans are pending than can be remembered;
  //               `degraded` then says how many are judged by the watermark instead.
  function decide(now, config, snapshot, stateRaw, workerId) {
    var g = gate(config);
    if (g.action !== 'READY') return plain(g.action, g.reason);
    if (!isInt(now) || now <= 0) return plain('CLOCK_INVALID', 'NOW_NOT_EPOCH_MS');
    var mode = config.mode;
    var ps = parseState(stateRaw, mode);
    if (ps.status === 'UNREADABLE') return plain('STATE_UNREADABLE', ps.reason);
    var st = ps.state;
    if (st && st.at > now + FUTURE_TOLERANCE_MS) return plain('STATE_UNREADABLE', 'STAMP_IN_FUTURE');
    if (st && st.sn > now + FUTURE_TOLERANCE_MS) return plain('STATE_UNREADABLE', 'SNAPSHOT_STAMP_IN_FUTURE');
    if (!snapshot || typeof snapshot !== 'object' || isArray(snapshot)) return plain('PENDING_UNREADABLE', 'SNAPSHOT_NOT_STAMPED');
    var pendingRows = snapshot.rows;
    if (!isArray(pendingRows)) return plain('PENDING_UNREADABLE', 'ROWS_NOT_AN_ARRAY');
    if (pendingRows.length > SNAPSHOT_ROWS_MAX) return plain('PENDING_UNREADABLE', 'SNAPSHOT_TOO_LARGE');
    var refusal = snapshotRefusal(snapshot, st, now);
    if (refusal !== '') return plain('SNAPSHOT_STALE', refusal);
    var takenAt = snapshot.takenAt;

    // One unit = one plan the Review page can approve: a standalone plan or a Combined Parent.
    var rounds = [], present = {}, seenPlan = {}, seenRo = {}, invalid = 0, children = 0, duplicates = 0, i, r;
    for (i = 0; i < pendingRows.length; i++) {
      r = roundIdentity(pendingRows[i]);
      if (!r.ok) { invalid++; continue; }
      if (r.isChild) { children++; continue; }
      if (r.entity === 'RO') {
        // REV19: Request Orders have their own id space; the same id as a plan is not a duplicate.
        if (seenRo['#' + r.planId] === 1) { duplicates++; continue; }
        seenRo['#' + r.planId] = 1;
      } else {
      if (seenPlan['#' + r.planId] === 1) { duplicates++; continue; }
      seenPlan['#' + r.planId] = 1;
      }
      present[r.digest] = 1;
      rounds.push(r);
    }
    rounds.sort(byAge);

    var changed = false, covered = {};
    if (st) {
      // An attempt whose outcome was never stored is treated as "unknown" once it is older than
      // any single execution can be: its rounds count as told. No resend follows from this.
      if (st.o === 'A' && now - st.at >= STALE_ATTEMPT_MS) {
        st.c = st.c.concat(st.a); st.a = []; st.o = 'UNK';
        if (st.ha > 0) st.hw = st.ha;
        st.ha = 0; changed = true;
      }
      // A round that is no longer pending is forgotten. This keeps the set bounded by what is
      // pending, and makes a plan that comes back to Pending count as new again.
      var c2 = [], a2 = [];
      for (i = 0; i < st.c.length; i++) if (present[st.c[i]] === 1) c2.push(st.c[i]);
      for (i = 0; i < st.a.length; i++) if (present[st.a[i]] === 1) a2.push(st.a[i]);
      if (c2.length !== st.c.length || a2.length !== st.a.length) changed = true;
      st.c = c2; st.a = a2;
      for (i = 0; i < c2.length; i++) covered[c2[i]] = 1;
      for (i = 0; i < a2.length; i++) covered[a2[i]] = 1;
    }

    // A round that is not individually remembered is NEW, unless a watermark is set and the round
    // was submitted before it: then a message already counted it (or it cannot be told apart from
    // one that was), and it is left to the daily reminder. It is never announced every 3 hours.
    var mark = st ? (st.ha > st.hw ? st.ha : st.hw) : 0;
    var fresh = [], assumed = [], undated = 0;
    for (i = 0; i < rounds.length; i++) {
      r = rounds[i];
      if (covered[r.digest] === 1) continue;
      if (mark > 0 && (r.submittedMs === null || r.submittedMs < mark - WATERMARK_MARGIN_MS)) {
        assumed.push(r);
        if (r.submittedMs === null) undated++;
      } else fresh.push(r);
    }
    // Back under the capacity: the rounds the watermark stood for are remembered one by one again
    // and the watermark is dropped. From here a plan that leaves and returns is new again.
    if (st && st.o !== 'A' && st.hw > 0 && st.c.length + assumed.length <= COVERED_CAP) {
      for (i = 0; i < assumed.length; i++) st.c.push(assumed[i].digest);
      st.hw = 0; mark = 0; assumed = []; undated = 0; changed = true;
    }

    function report(out, isDegraded, rememberedCount) {
      out.pendingCount = rounds.length; out.newCount = fresh.length; out.invalidRows = invalid;
      out.childRows = children; out.duplicateRows = duplicates;
      if (isDegraded) {
        out.health = 'DEGRADED';
        out.degraded = { reason: 'PENDING_OVER_CAPACITY', capacity: COVERED_CAP, remembered: rememberedCount, judgedByWatermark: rounds.length - rememberedCount, assumedTold: assumed.length, undated: undated };
      }
      return out;
    }

    function skip(action, reason) {
      var out = report(plain(action, reason), mark > 0, st ? st.c.length + st.a.length : 0);
      if (changed) {
        st.sr = st.sr + 1; st.sn = takenAt;
        var ser = serialiseState(st);
        if (ser.ok) { out.store = true; out.stateRaw = ser.raw; }
      }
      return out;
    }

    function reserve(kind, listed) {
      if (typeof workerId !== 'string' || !/^[0-9A-Za-z]{1,24}$/.test(workerId)) return skip('RESERVATION_ID_INVALID', 'WORKER_ID');
      var keep = st ? st.c : [];
      var room = COVERED_CAP - keep.length, add = [], j;
      for (j = 0; j < fresh.length && add.length < room; j++) add.push(fresh[j].digest);
      // Not every new round fits: this message still counts all of them, so its snapshot time is
      // proposed as the watermark. It only takes effect if the message is accepted or unknown.
      var over = fresh.length > add.length;
      var next = {
        v: 2, m: mode, at: now, k: kind, o: 'A', rid: now.toString(36) + '-' + workerId,
        dd: kind === 'D' ? taipeiDay(now) : (st ? st.dd : ''), c: keep, a: add,
        sr: (st ? st.sr : 0) + 1, sn: takenAt, hw: st ? st.hw : 0, ha: over ? takenAt : 0
      };
      var ser = serialiseState(next);
      if (!ser.ok) return skip('STATE_UNWRITABLE', ser.reason);
      var roPending = 0;
      for (j = 0; j < rounds.length; j++) if (rounds[j].entity === 'RO') roPending++;
      // REV19: with any Request Order counted, every listed name says which entity it is.
      var plans = [];
      for (j = 0; j < listed.length && j < LIST_CAP; j++) plans.push((roPending > 0 ? (listed[j].entity === 'RO' ? 'RO ' : 'SP ') : '') + (listed[j].planNo !== '' ? listed[j].planNo : listed[j].planId));
      var isDegraded = next.hw > 0 || next.ha > 0;
      var out = report(plain(kind === 'D' ? 'SEND_DAILY' : 'SEND_NEW', ''), isDegraded, keep.length + add.length);
      out.send = true; out.store = true; out.stateRaw = ser.raw;
      out.reservation = { rid: next.rid, at: now, kind: kind, mode: mode };
      out.summary = { kind: kind, mode: mode, pendingCount: rounds.length, newCount: fresh.length, plans: plans, listedTotal: listed.length, degraded: isDegraded, roPending: roPending };
      return out;
    }

    if (rounds.length === 0) return skip('SKIP_NOTHING_PENDING', invalid > 0 ? 'ONLY_INVALID_ROWS' : (children > 0 ? 'ONLY_CHILD_ROWS' : ''));

    // Opt-in LIVE policy: the reservation timestamp distinguishes today's two slots
    // without changing or resetting the existing bounded state format.
    if (mode === 'LIVE' && config.dailySchedule === 'DAILY_10_15') {
      var slotHour = Math.floor(((now + TAIPEI_OFFSET_MS) % DAY_MS) / HOUR_MS);
      if (slotHour !== 10 && slotHour !== 15) return skip('SKIP_OUTSIDE_SCHEDULE', '');
      var slotStart = dailyWindowStart(now) + (slotHour === 15 ? 5 * HOUR_MS : 0);
      if (st && st.dd === taipeiDay(now) && st.at >= slotStart) return skip('SKIP_DAILY_ALREADY_DONE', '');
      if (st && st.at + COOLDOWN_MS > slotStart) return skip('SKIP_DAILY_IN_COOLDOWN', '');
      return reserve('D', rounds);
    }

    var inCooldown = st ? cooldownActive(st.at, now) : false;
    var daily = 'NOT_IN_WINDOW';
    if (inDailyWindow(now)) {
      if (st && st.dd === taipeiDay(now)) daily = 'DONE';
      // The daily reminder is judged against the cooldown AT 10:00, not at the firing time, so a
      // day that is skipped stays skipped: it is not sent later in the window or at 12:00.
      else if (st && st.at + COOLDOWN_MS > dailyWindowStart(now)) daily = 'SKIPPED';
      else daily = 'DUE';
    }

    if (daily === 'DUE') return reserve('D', rounds);

    var blocked = fresh.length === 0 ? 'NOTHING_NEW' : (inCooldown ? 'NEW_WAITING_FOR_COOLDOWN' : '');
    if (blocked !== '') {
      if (daily === 'DONE') return skip('SKIP_DAILY_ALREADY_DONE', blocked);
      if (daily === 'SKIPPED') return skip('SKIP_DAILY_IN_COOLDOWN', blocked);
      return skip(fresh.length === 0 ? 'SKIP_NO_NEW' : 'SKIP_COOLDOWN', blocked);
    }
    return reserve('N', fresh);
  }

  // ---------------------------------------------------------------- reservation checks

  // Compare-and-set, as a pure function: a worker may store only if what is stored now is still
  // exactly what it decided from. Absent, null and '' are the same "nothing stored".
  function sameState(basisRaw, currentRaw) {
    var x = (basisRaw === null || basisRaw === undefined) ? '' : basisRaw;
    var y = (currentRaw === null || currentRaw === undefined) ? '' : currentRaw;
    return typeof x === 'string' && typeof y === 'string' && x === y;
  }

  // The read-back check: is MY reservation the one that is stored, still awaiting its outcome?
  function confirmStored(raw, reservation) {
    if (!reservation || typeof reservation !== 'object') return false;
    var ps = parseState(raw, reservation.mode);
    if (ps.status !== 'OK') return false;
    return ps.state.rid === reservation.rid && ps.state.at === reservation.at && ps.state.o === 'A';
  }

  // ---------------------------------------------------------------- outcome

  // outcome = { type: 'HTTP', status: <number> } | { type: 'TIMEOUT' } | { type: 'EXCEPTION' }
  //         | { type: 'NOT_SENT' } (R6).
  // No response text and no exception text is ever passed in.
  // NOT_SENT may only be passed by a caller that can prove it made no HTTP call for this
  // reservation (it gave up before calling). It is not a refusal by the Chat API and carries no
  // HTTP status (absent or 0); anything else with it is contradictory and is read as unknown.
  // A reservation whose fate cannot be proven (a worker that died, a call that was made) is never
  // NOT_SENT: it stays unknown.
  function classifyOutcome(outcome) {
    if (outcome && typeof outcome === 'object' && outcome.type === 'NOT_SENT') return (outcome.status === undefined || outcome.status === 0) ? 'NS' : 'UNK';
    if (!outcome || typeof outcome !== 'object' || outcome.type !== 'HTTP' || !isInt(outcome.status)) return 'UNK';
    var s = outcome.status;
    if (s >= 200 && s <= 299) return 'OK';     // accepted by the API - not "read by the approver"
    if (s === 429) return 'RL';                // definitely not delivered
    if (s >= 400 && s <= 499) return 'REJ';    // definitely not delivered
    return 'UNK';                              // 5xx, 1xx, 3xx, anything else: unknown
  }

  // The cooldown start (`at`) is never changed here, whatever the outcome.
  //   OK / UNK  -> the attempt's rounds count as told (they will only come up at the daily scan)
  //   REJ / RL  -> they stay un-notified and are picked up as new once the cooldown has passed
  //   NS        -> the same as REJ / RL (nothing went out), but recorded as "not sent", never as
  //                a refusal. The cooldown is NOT lifted for it (open behaviour question, R6).
  // The attempt's watermark follows the same rule: it is adopted on OK / UNK and dropped on a
  // definite refusal, so a refused message never makes an un-remembered round look told.
  function applyOutcome(stateRaw, reservation, outcome) {
    var cls = classifyOutcome(outcome);
    var no = function (code) { return { ok: false, code: code, store: false, stateRaw: null, outcomeClass: cls, counted: false }; };
    if (!reservation || typeof reservation !== 'object') return no('RESERVATION_MISSING');
    var ps = parseState(stateRaw, reservation.mode);
    if (ps.status === 'ABSENT') return no('STATE_ABSENT');
    if (ps.status !== 'OK') return no('STATE_UNREADABLE');
    var st = ps.state;
    if (st.rid !== reservation.rid || st.at !== reservation.at) return no('RESERVATION_NOT_CURRENT');
    if (st.o !== 'A') return no('ALREADY_SETTLED');
    var counted = cls === 'OK' || cls === 'UNK';
    if (counted) st.c = st.c.concat(st.a);
    if (counted && st.ha > 0) st.hw = st.ha;
    st.a = [];
    st.ha = 0;
    st.o = cls;
    st.sr = st.sr + 1;
    var ser = serialiseState(st);
    if (!ser.ok) return no('STATE_UNWRITABLE');
    return { ok: true, code: '', store: true, stateRaw: ser.raw, outcomeClass: cls, counted: counted, nextSendNotBefore: st.at + COOLDOWN_MS };
  }

  // ---------------------------------------------------------------- unreadable state: diagnosis and restore

  // A description of a stored value that is safe to copy into a report: reason code, size, a
  // fingerprint, the names of the fields, and a few values that can only be fixed words or
  // numbers of things. It never returns the value, a digest, the reservation id or an exact
  // stamp (only the Taipei day of the last reservation).
  function diagnoseState(raw, mode) {
    var ps = parseState(raw, mode);
    var out = {
      status: ps.status, reason: ps.reason, valueType: raw === null ? 'null' : (isArray(raw) ? 'array' : typeof raw),
      length: typeof raw === 'string' ? raw.length : 0, fingerprint: typeof raw === 'string' && raw !== '' ? digest72(raw) : '',
      json: false, knownFields: [], unknownFieldCount: 0, missingFields: [],
      version: '', modeField: '', kind: '', outcome: '', stampDay: '', dailyDay: '', setSizes: ''
    };
    if (typeof raw !== 'string' || raw === '') return out;
    var o;
    try { o = JSON.parse(raw.length > 4 * MAX_STATE_CHARS ? '' : raw); } catch (e) { return out; }
    if (!o || typeof o !== 'object' || isArray(o)) return out;
    out.json = true;
    var want = STATE_KEYS.split(','), k, i;
    for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) {
      if ((',' + STATE_KEYS + ',').indexOf(',' + k + ',') !== -1) out.knownFields.push(k); else out.unknownFieldCount++;
    }
    out.knownFields.sort();
    for (i = 0; i < want.length; i++) if (!Object.prototype.hasOwnProperty.call(o, want[i])) out.missingFields.push(want[i]);
    if (o.v === 1 || o.v === 2) out.version = String(o.v);
    if (o.m === 'TEST' || o.m === 'LIVE') out.modeField = o.m;
    if (o.k === 'N' || o.k === 'D') out.kind = o.k;
    if (o.o === 'A' || o.o === 'OK' || o.o === 'REJ' || o.o === 'RL' || o.o === 'NS' || o.o === 'UNK') out.outcome = o.o;
    if (isInt(o.at) && o.at > 0 && o.at < 8640000000000000 - DAY_MS) out.stampDay = taipeiDay(o.at);
    if (typeof o.dd === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(o.dd)) out.dailyDay = o.dd;
    if (isArray(o.c) && isArray(o.a)) out.setSizes = o.c.length + '+' + o.a.length;
    return out;
  }

  // The value an APPROVED manual restore writes in place of an unreadable one. Nothing calls
  // this automatically. It keeps the risk that a message went out just before the state broke:
  //   - the cooldown starts now, so nothing can be sent for 3 hours;
  //   - when the restore happens at or after today's 10:00, today's daily is taken as done;
  //   - the outcome is recorded as unknown, never as sent or as not sent.
  // The notified set is empty: which plans were told is lost, and is not invented.
  function recoveryState(now, mode, operatorToken) {
    if (mode !== 'TEST' && mode !== 'LIVE') return { ok: false, reason: 'MODE', raw: null };
    if (!isInt(now) || now <= 0) return { ok: false, reason: 'NOW_NOT_EPOCH_MS', raw: null };
    if (typeof operatorToken !== 'string' || !/^[0-9A-Za-z]{1,24}$/.test(operatorToken)) return { ok: false, reason: 'OPERATOR_TOKEN', raw: null };
    var ser = serialiseState({
      v: 2, m: mode, at: now, k: 'N', o: 'UNK', rid: now.toString(36) + '-' + operatorToken,
      dd: now >= dailyWindowStart(now) ? taipeiDay(now) : '', c: [], a: [], sr: 1, sn: now, hw: 0, ha: 0
    });
    if (!ser.ok) return { ok: false, reason: ser.reason, raw: null };
    return { ok: true, reason: '', raw: ser.raw, nextSendNotBefore: now + COOLDOWN_MS };
  }

  // ---------------------------------------------------------------- message

  // Allow-list, not an escape sequence: every character outside it becomes '?'. So user text can
  // never form a mention, a link or formatting, whatever the Chat syntax turns out to be.
  function cleanText(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    s = s.replace(/[^A-Za-z0-9 #()+,\-]/g, '?').replace(/ +/g, ' ').replace(/^ +| +$/g, '');
    if (s === '') return '(no number)';
    if (s.length > PLAN_NO_MAX) s = s.slice(0, PLAN_NO_MAX - 3) + '...';
    return s;
  }

  function safeSiteUrl(u) {
    if (typeof u !== 'string' || u.length > 200) return '';
    return /^https:\/\/[A-Za-z0-9.\-]{1,100}(\/[A-Za-z0-9._\/\-]{0,100})?$/.test(u) ? u : '';
  }

  // summary = the `summary` of a SEND_* decision. The mention is built from configuration only.
  function buildMessage(summary, config) {
    var g = gate(config);
    if (g.action !== 'READY') return { ok: false, reason: g.action, text: '' };
    if (!summary || typeof summary !== 'object' || !isInt(summary.pendingCount) || summary.pendingCount < 1) {
      return { ok: false, reason: 'NOTHING_TO_SAY', text: '' };
    }
    if (summary.kind !== 'N' && summary.kind !== 'D') return { ok: false, reason: 'KIND', text: '' };
    if (summary.mode !== config.mode) return { ok: false, reason: 'WRONG_MODE', text: '' };
    var n = summary.pendingCount;
    var fresh = isInt(summary.newCount) && summary.newCount >= 0 ? summary.newCount : 0;
    var ro = isInt(summary.roPending) && summary.roPending > 0 && summary.roPending <= n ? summary.roPending : 0;
    var sp = n - ro;
    // REV19: with no Request Order counted the text is exactly the Shipping Plan text.
    var noun = ro === 0 ? (n === 1 ? ' Shipping Plan is ' : ' Shipping Plans are ') :
      ' ' + (sp > 0 ? sp + (sp === 1 ? ' Shipping Plan and ' : ' Shipping Plans and ') : '') + ro + (ro === 1 ? ' Request Order' : ' Request Orders') + (n === 1 ? ' is ' : ' are ');
    var count = ro === 0 ? String(n) : '';
    var lines = [];
    if (config.mode === 'TEST') lines.push('[TEST - not a real approval request]');
    if (summary.kind === 'D') lines.push('<users/' + config.mentionUserId + '> Daily reminder: ' + count + noun.slice(ro === 0 ? 0 : 1) + 'still waiting for approval.');
    else lines.push('<users/' + config.mentionUserId + '> ' + count + noun.slice(ro === 0 ? 0 : 1) + 'waiting for approval (' + fresh + ' new since the last notice).');
    var src = isArray(summary.plans) ? summary.plans : [], shown = [], i;
    for (i = 0; i < src.length && i < LIST_CAP; i++) shown.push(cleanText(src[i]));
    var total = isInt(summary.listedTotal) && summary.listedTotal >= shown.length ? summary.listedTotal : shown.length;
    if (shown.length > 0) {
      lines.push((summary.kind === 'D' ? (ro > 0 ? 'Pending: ' : 'Plans: ') : 'New: ') + shown.join(', ') + (total > shown.length ? ' and ' + (total - shown.length) + ' more' : ''));
    }
    if (summary.degraded === true) lines.push(ro > 0 ? 'Note: more than ' + COVERED_CAP + ' approvals are pending, so only items submitted after the last notice count as new.' :
      'Note: more than ' + COVERED_CAP + ' plans are pending, so only plans submitted after the last notice count as new.');
    var site = safeSiteUrl(config.siteUrl);
    if (site !== '') lines.push('Open: ' + site);
    if (sp > 0) lines.push('Where: Weekly Shipping Plan, status filter Pending Approval');
    if (ro > 0) lines.push('Where: Order Planning, Request Orders, status Pending Approval');
    return { ok: true, reason: '', text: lines.join('\n') };
  }

  return {
    COOLDOWN_MS: COOLDOWN_MS,
    STALE_ATTEMPT_MS: STALE_ATTEMPT_MS,
    COVERED_CAP: COVERED_CAP,
    MAX_STATE_CHARS: MAX_STATE_CHARS,
    LIST_CAP: LIST_CAP,
    SNAPSHOT_MAX_AGE_MS: SNAPSHOT_MAX_AGE_MS,
    SNAPSHOT_ROWS_MAX: SNAPSHOT_ROWS_MAX,
    WATERMARK_MARGIN_MS: WATERMARK_MARGIN_MS,
    gate: gate,
    taipeiDay: taipeiDay,
    dailyWindowStart: dailyWindowStart,
    inDailyWindow: inDailyWindow,
    submittedMs: submittedMs,
    roundIdentity: roundIdentity,
    parseState: parseState,
    serialiseState: serialiseState,
    decide: decide,
    sameState: sameState,
    confirmStored: confirmStored,
    classifyOutcome: classifyOutcome,
    applyOutcome: applyOutcome,
    diagnoseState: diagnoseState,
    recoveryState: recoveryState,
    cleanText: cleanText,
    buildMessage: buildMessage
  };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = KMChatApprovalCooldown; }
// ===== END assets/specs/candidates/chat-approval/chat-approval-cooldown-core.js =====

// ===== BEGIN assets/specs/candidates/chat-approval-wrapper/chat-approval-wrapper-candidate.js =====
/*
 * Chat approval notifier - wrapper (R5 CANDIDATE, runs against injected adapters only).
 *
 * STATUS: candidate. This file is not loaded by any page, router, manifest, bundle, trigger or
 * Apps Script project, and it has no caller. It names no Google service: every outside effect
 * goes through an adapter object the caller passes in. The only adapters that exist are the
 * stand-ins in assets/tests/chat-approval-wrapper-stub.test.cjs. Nothing here was run against a
 * real lock, a real property store, a real sheet or a real webhook.
 *
 * It lives in its own folder because the R4 core test requires the core's folder to hold the
 * core file and nothing else.
 *
 * What it is: the sequence around the pure core (chat-approval-cooldown-core.js, R4 plus the R6
 * NOT_SENT outcome class):
 *
 *   begin()   1. read the mode. Not TEST / LIVE -> stop; that one property is all that was read.
 *             2. read that mode's settings. Missing or malformed -> stop. No lock, no sheet
 *                read, no HTTP call.
 *             3. tryLock, short. Busy -> stop.
 *             4. INSIDE THAT ONE LOCK HOLD, in this order: clock; the state string (its revision
 *                is taken from it); the shipping_plans rows; clock again; decide(). A read that
 *                fails is its own answer. It is never passed on as "no plan is pending".
 *             5. still inside: the message text is built first (so a text that cannot be built
 *                costs no state); the state is re-read and must still be the string that was
 *                decided on; the new string is written; it is READ BACK and must be this
 *                worker's reservation, still awaiting its outcome. Anything else -> no send, and
 *                a reservation that did get stored is settled as "not sent" where possible.
 *             6. the lock is released. A release that cannot be confirmed -> no send.
 *   send()    7. ONE HTTP call, outside the lock. Never repeated, whatever comes back.
 *   settle()  8. the lock is taken again, the state is read again, and the outcome is stored
 *                only if the stored reservation is still this worker's and still unsettled.
 *                Another worker's reservation or state is never overwritten.
 *
 * runScan() = begin, then send, then settle. The three steps are exported separately only so a
 * test can stop a worker between them.
 *
 * What one "plan waiting for approval" is - read from the source, not from a fixture:
 *   - Review Approve posts ONE shipping_plan_id (assets/js/pages/shipping-plan.js:1193, :2047);
 *     the router hands it to one handler (01_router.gs:538-539), which finds the one
 *     shipping_plans row with that id (11_shipping_plan_handlers.gs:1090-1094) and moves that
 *     row from pending_approval to approved (:1265-1268).
 *   - A "Combined Plan" in the source that was read is ONE row: lines of several marketplaces
 *     under one header whose marketplace is the marker MULTI and whose parent is its own id
 *     (11_shipping_plan_handlers.gs:601-607, :734-746). It is one unit, approved like any other.
 *   - A row whose parent_shipping_plan_id names ANOTHER plan is refused for submit / approve /
 *     cancel (11_shipping_plan_handlers.gs:1141-1148). No server handler that creates such a row
 *     was found: the browser API file has a combine call (operation-system-db-api.js:6501) and
 *     the router has no branch for it. So such rows are a guarded-against shape, not a shape the
 *     read source produces. The core does not count them; this file passes the parent column on.
 *   - Pending = status is exactly pending_approval after trimming, and completed_at is blank,
 *     as the Review page filters (assets/js/pages/shipping-plan.js:717-719, :982).
 *   - The live sheet was not read. Whether it holds rows the source does not produce is unknown.
 *
 * Adapters (all required; each call may throw, and every throw is caught and classified):
 *   props   getProperty(key) -> string, or null when the key does not exist
 *           setProperty(key, value)
 *   lock    tryLock(milliseconds) -> true when obtained;  releaseLock();  hasLock() (optional)
 *   sheet   readShippingPlans() -> the whole shipping_plans range as a list of rows, header
 *           row first. There is no write method: this file cannot write a sheet.
 *           readRequestOrders() (REV19, optional) -> the whole request_orders range, header row
 *           first. Offered by the adapter only when Request Order notices are switched on.
 *   http    post(url, bodyText) -> { status: <number>, body: <string> }. It must NOT follow
 *           redirects and must NOT throw for a non-2xx answer. A throw whose error object has
 *           kmTimeout === true is a timeout; any other throw is an unclassified failure.
 *   clock   now() -> epoch milliseconds
 *   newWorkerId() -> 1 to 24 characters of [0-9A-Za-z], different for every execution
 *
 * The report returned to the caller holds fixed code words and counts only. It never holds the
 * webhook address, the mention id, the message text, a response body or an exception text.
 *
 * Plain ES5, so the same text can later run in Apps Script and in Node.
 */
var KMChatApprovalWrapper = (function () {
  'use strict';

  var MODE_KEY = 'KM_CHAT_APPROVAL_MODE';
  var SITE_URL_KEY = 'KM_CHAT_APPROVAL_SITE_URL';
  // Both waits are CANDIDATE ENGINEERING BUDGETS (R6): they bound how long a worker WAITS to get
  // the lock, not how long anyone HOLDS it. No hold time is promised; the native lock and
  // property costs were not measured. The HTTP call always runs after the lock is released.
  var SCAN_LOCK_WAIT_MS = 5000;        // a scan that cannot get the lock quickly gives up: the next one is 10 minutes away
  var OUTCOME_LOCK_WAIT_MS = 30000;    // the call has been made: waiting to record its outcome is worth more
  var WEBHOOK_PREFIX = 'https://chat.googleapis.com/v1/spaces/';   // public API host, from the public documentation
  var WEBHOOK_MAX_CHARS = 2000;        // under the documented URL length limit of a fetch
  var MESSAGE_MAX_CHARS = 4000;        // far under the documented message size limit
  var RESPONSE_BODY_MAX_CHARS = 100000;
  var PENDING_STATUS = 'pending_approval';
  var COLUMNS = ['shipping_plan_id', 'parent_shipping_plan_id', 'shipping_plan_no', 'status', 'plan_version', 'submitted_at', 'completed_at'];
  // REV19: the request_orders columns read (13_ REQUEST_ORDERS_HEADERS_). Pending = request_status is
  // exactly pending_approval after trimming; a blank request_status falls back to a status column,
  // as 13_ procurementReqStatus_ reads it.
  var RO_COLUMNS = ['request_order_id', 'request_order_no', 'request_order_version', 'request_status', 'submitted_at'];
  // A reservation given up inside begin(), before send() could run: this execution provably made
  // no HTTP call for it. The core stores it as class NS ("not sent"), never as a Chat API
  // refusal, and it carries no HTTP status. It is used ONLY on the two paths in begin() below;
  // once send() has started, every outcome comes from the HTTP answer (or is unknown).
  var NOT_SENT = { type: 'NOT_SENT' };

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function isArray(x) { return Object.prototype.toString.call(x) === '[object Array]'; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function webhookKey(mode) {
    return 'KM_CHAT_APPROVAL_' + mode + '_WEBHOOK_URL';
  }
  function mentionKey(mode) {
    return 'KM_CHAT_APPROVAL_' + mode + '_MENTION_USER_ID';
  }
  function stateKey(mode) {
    return 'KM_CHATN_' + mode + '_STATE';
  }

  function newReport() {
    return {
      mode: '', outcome: '', reason: '', decision: '',
      httpCalls: 0, delivery: 'NOT_ATTEMPTED', deliveryDetail: '', httpStatus: 0,
      stateWrite: 'NOT_NEEDED', reservation: 'NONE', outcomeWrite: 'NOT_NEEDED', lockReleaseFailed: false,
      health: '', pendingCount: 0, newCount: 0, childRows: 0, invalidRows: 0, duplicateRows: 0, degraded: null
    };
  }

  function fail(rep, outcome, reason) {
    rep.outcome = outcome;
    rep.reason = reason || '';
    return false;
  }

  // ---------------------------------------------------------------- configuration

  // The Space an address posts into, or '' when the address does not have exactly the documented
  // shape https://chat.googleapis.com/v1/spaces/<SPACE>/messages?key=<KEY>&token=<TOKEN>
  // (key and token once each, in either order, nothing else: no port, user, fragment, extra path,
  // extra parameter or encoded character in the Space id). The result is compared, never shown.
  function webhookSpace(hook) {
    if (typeof hook !== 'string' || hook.length > WEBHOOK_MAX_CHARS || hook.indexOf(WEBHOOK_PREFIX) !== 0) return '';
    var i, c;
    for (i = 0; i < hook.length; i++) {
      c = hook.charCodeAt(i);
      if (c <= 32 || c >= 127) return '';
    }
    var rest = hook.slice(WEBHOOK_PREFIX.length);
    var q = rest.indexOf('?');
    if (q < 0 || rest.indexOf('#') >= 0) return '';
    var path = rest.slice(0, q), query = rest.slice(q + 1);
    var tail = '/messages';
    if (path.length <= tail.length || path.slice(path.length - tail.length) !== tail) return '';
    var space = path.slice(0, path.length - tail.length);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(space)) return '';
    var parts = query.split('&'), seen = {};
    if (parts.length !== 2) return '';
    for (i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      if (eq <= 0) return '';
      var name = parts[i].slice(0, eq), value = parts[i].slice(eq + 1);
      if ((name !== 'key' && name !== 'token') || has(seen, name)) return '';
      if (!/^[A-Za-z0-9_.~%=-]{1,1024}$/.test(value)) return '';
      seen[name] = true;
    }
    return space;
  }

  // '' when the stored webhook address may be used, else the reason it may not.
  function webhookRefusal(hook, otherHook) {
    if (typeof hook !== 'string' || hook === '') return 'WEBHOOK_MISSING';
    var space = webhookSpace(hook);
    if (space === '') return 'WEBHOOK_MALFORMED';
    // TEST and LIVE must not reach the same Space. A webhook is bound to the Space it was created
    // in, so two addresses with different secrets can still reach one Space: the Space ids are
    // compared, without regard to letter case (a difference only in case is not proof of two
    // Spaces). The other mode's address is read for this comparison only; it is never used, kept
    // or reported. If it is set but cannot be read as one Space, isolation cannot be shown.
    if (otherHook === null || otherHook === undefined || otherHook === '') return '';
    var otherSpace = webhookSpace(otherHook);
    if (otherSpace === '') return 'WEBHOOK_OTHER_MODE_UNVERIFIABLE';
    if (otherSpace.toLowerCase() === space.toLowerCase()) return 'WEBHOOK_SHARED_BETWEEN_MODES';
    return '';
  }

  // Returns null (and fills the report) when the notifier is off or not configured.
  function readConfig(core, props, rep) {
    var mode;
    try { mode = props.getProperty(MODE_KEY); } catch (eMode) { fail(rep, 'CONFIG_UNREADABLE', 'MODE'); return null; }
    if (mode !== 'TEST' && mode !== 'LIVE') {
      var g0 = core.gate({ mode: mode });
      fail(rep, 'OFF', g0.reason);
      return null;
    }
    rep.mode = mode;
    var hook, id, site, otherHook;
    try {
      hook = props.getProperty(webhookKey(mode));
      id = props.getProperty(mentionKey(mode));
      site = props.getProperty(SITE_URL_KEY);
      otherHook = props.getProperty(webhookKey(mode === 'TEST' ? 'LIVE' : 'TEST'));
    } catch (eSet) { fail(rep, 'CONFIG_UNREADABLE', 'SETTINGS'); return null; }
    var hookReason = webhookRefusal(hook, otherHook);
    if (hookReason !== '') { fail(rep, 'NOT_CONFIGURED', hookReason); return null; }
    var cfg = { mode: mode, webhookPresent: true, mentionUserId: id, siteUrl: typeof site === 'string' ? site : '' };
    if (mode === 'LIVE') {
      var schedule;
      try { schedule = props.getProperty('KM_CHAT_APPROVAL_LIVE_SCHEDULE'); }
      catch (eSchedule) { fail(rep, 'CONFIG_UNREADABLE', 'SETTINGS'); return null; }
      if (schedule !== null && schedule !== undefined && schedule !== '' && schedule !== 'DAILY_10_15') {
        fail(rep, 'NOT_CONFIGURED', 'SETTINGS'); return null;
      }
      if (schedule === 'DAILY_10_15') cfg.dailySchedule = schedule;
    }
    var g = core.gate(cfg);
    if (g.action !== 'READY') { fail(rep, g.action, g.reason); return null; }
    return { cfg: cfg, webhook: hook, stateKey: stateKey(mode) };
  }

  // ---------------------------------------------------------------- the pending rows

  function cell(row, index) {
    var v = row[index];
    return (v === null || v === undefined) ? '' : String(v).trim();
  }

  // values = the whole shipping_plans range, header row first. A range that does not look like
  // that table is refused; it is not read as "nothing is pending".
  function pendingRows(values) {
    if (!isArray(values) || values.length < 1 || !isArray(values[0])) return { ok: false, reason: 'NO_HEADER_ROW', rows: null };
    var header = values[0], idx = {}, i, j, name, r;
    for (j = 0; j < header.length; j++) {
      name = cell(header, j);
      if (COLUMNS.indexOf(name) === -1) continue;
      if (has(idx, name)) return { ok: false, reason: 'COLUMN_TWICE', rows: null };
      idx[name] = j;
    }
    for (i = 0; i < COLUMNS.length; i++) {
      if (!has(idx, COLUMNS[i])) return { ok: false, reason: 'COLUMN_MISSING', rows: null };
    }
    var rows = [];
    for (i = 1; i < values.length; i++) {
      r = values[i];
      if (!isArray(r)) return { ok: false, reason: 'ROW_NOT_A_LIST', rows: null };
      if (cell(r, idx.status) !== PENDING_STATUS) continue;
      if (cell(r, idx.completed_at) !== '') continue;
      rows.push({
        shipping_plan_id: r[idx.shipping_plan_id], parent_shipping_plan_id: r[idx.parent_shipping_plan_id],
        shipping_plan_no: r[idx.shipping_plan_no], plan_version: r[idx.plan_version], submitted_at: r[idx.submitted_at]
      });
    }
    return { ok: true, reason: '', rows: rows };
  }

  // REV19: values = the whole request_orders range, header row first. Refused like pendingRows when
  // it does not look like that table. Each Pending Approval row becomes an RO round row for the core.
  function roPendingRows(values) {
    if (!isArray(values) || values.length === 0 || !isArray(values[0])) return { ok: false, reason: 'NO_HEADER_ROW', rows: null };
    var header = values[0], idx = {}, fallback = -1, i, j, name, r, st;
    for (j = 0; j < header.length; j++) {
      name = cell(header, j);
      if (name === 'status') { if (fallback !== -1) return { ok: false, reason: 'COLUMN_TWICE', rows: null }; fallback = j; continue; }
      if (RO_COLUMNS.indexOf(name) === -1) continue;
      if (has(idx, name)) return { ok: false, reason: 'COLUMN_TWICE', rows: null };
      idx[name] = j;
    }
    for (i = 0; i < RO_COLUMNS.length; i++) {
      if (!has(idx, RO_COLUMNS[i])) return { ok: false, reason: 'COLUMN_MISSING', rows: null };
    }
    var rows = [];
    for (i = 1; i < values.length; i++) {
      r = values[i];
      if (!isArray(r)) return { ok: false, reason: 'ROW_NOT_A_LIST', rows: null };
      st = cell(r, idx.request_status);
      if (st === '' && fallback !== -1) st = cell(r, fallback);
      if (st !== PENDING_STATUS) continue;
      rows.push({
        entity: 'RO', shipping_plan_id: r[idx.request_order_id], parent_shipping_plan_id: '',
        shipping_plan_no: r[idx.request_order_no], plan_version: r[idx.request_order_version], submitted_at: r[idx.submitted_at]
      });
    }
    return { ok: true, reason: '', rows: rows };
  }

  // ---------------------------------------------------------------- lock

  // true only when the release is known to have happened.
  function release(lock) {
    try { lock.releaseLock(); } catch (eRel) { return false; }
    try { if (typeof lock.hasLock === 'function' && lock.hasLock() === true) return false; } catch (eHas) { return false; }
    return true;
  }

  // ---------------------------------------------------------------- storing an outcome

  // Runs inside a lock hold. The core compares the stored reservation with this worker's own
  // (id and time) and refuses when it is another one or already settled; then nothing is written.
  function storeOutcomeInLock(core, props, key, reservation, outcome) {
    var cur, back;
    try { cur = props.getProperty(key); } catch (eRead) { return 'READ_FAILED'; }
    var ao = core.applyOutcome(cur, reservation, outcome);
    if (!ao.ok) return ao.code;
    try { props.setProperty(key, ao.stateRaw); } catch (eSet) { return 'WRITE_FAILED'; }
    try { back = props.getProperty(key); } catch (eBack) { return 'NOT_CONFIRMED'; }
    return core.sameState(ao.stateRaw, back) ? 'STORED' : 'NOT_CONFIRMED';
  }

  function storeOutcome(core, ad, rep, key, reservation, outcome) {
    var locked = false, result;
    try { locked = ad.lock.tryLock(OUTCOME_LOCK_WAIT_MS) === true; } catch (eLock) { return 'LOCK_ERROR'; }
    if (!locked) return 'LOCK_BUSY';
    try { result = storeOutcomeInLock(core, ad.props, key, reservation, outcome); } catch (eAny) { result = 'INTERNAL_ERROR'; }
    if (!release(ad.lock)) rep.lockReleaseFailed = true;
    return result;
  }

  // Runs inside the scan's lock hold, after a reservation could not be confirmed. Nothing was
  // sent. If the reservation is in the store, it is settled as NOT_SENT, so its plans stay
  // un-notified instead of being taken as told once the attempt goes stale.
  function abandonInLock(core, props, key, basisRaw, reservation) {
    var cur;
    try { cur = props.getProperty(key); } catch (eRead) { return 'UNSETTLED'; }
    if (core.sameState(basisRaw, cur)) return 'NOT_STORED';
    return storeOutcomeInLock(core, props, key, reservation, NOT_SENT) === 'STORED' ? 'SETTLED_NOT_SENT' : 'UNSETTLED';
  }

  // ---------------------------------------------------------------- the scan, inside the lock

  // Returns true only when this worker's reservation is stored and confirmed by a read-back.
  function scanInLock(core, ad, conf, workerId, t) {
    var rep = t.report, props = ad.props, key = conf.stateKey;
    var takenAt, now, raw, values, cur, back;

    try { takenAt = ad.clock.now(); } catch (eClock) { return fail(rep, 'CLOCK_INVALID', 'CLOCK_THREW'); }
    if (!isInt(takenAt) || takenAt <= 0) return fail(rep, 'CLOCK_INVALID', 'NOW_NOT_EPOCH_MS');

    try { raw = props.getProperty(key); } catch (eState) { return fail(rep, 'STATE_READ_FAILED', 'BEFORE_ROWS'); }
    // R17-H2d: a one-send limit declared by the adapter (ad.oneSend, TEST only) is checked again here,
    // under the lock: any state at all means the one send was already attempted by another run.
    if (ad.oneSend === true && conf.cfg.mode === 'TEST' && raw !== null && raw !== undefined && raw !== '') {
      return fail(rep, 'WRONG_ENVIRONMENT', 'TEST_ONE_SEND_USED');
    }
    var ps = core.parseState(raw, conf.cfg.mode);
    // Fail closed, and never reset: an unreadable value stays as it is until an approved restore.
    if (ps.status === 'UNREADABLE') return fail(rep, 'STATE_UNREADABLE', ps.reason);
    var stateRev = ps.state ? ps.state.sr : 0;

    try { values = ad.sheet.readShippingPlans(); } catch (eSheet) { return fail(rep, 'PENDING_READ_FAILED', 'SHEET_THREW'); }
    var pend = pendingRows(values);
    if (!pend.ok) return fail(rep, 'PENDING_UNREADABLE', pend.reason);
    // REV19: Request Orders Pending Approval, in the same snapshot, only when the adapter offers them.
    if (typeof ad.sheet.readRequestOrders === 'function') {
      var roValues;
      try { roValues = ad.sheet.readRequestOrders(); } catch (eRo) { return fail(rep, 'PENDING_READ_FAILED', 'RO_SHEET_THREW'); }
      var roPend = roPendingRows(roValues);
      if (!roPend.ok) return fail(rep, 'PENDING_UNREADABLE', roPend.reason);
      pend = { ok: true, reason: '', rows: pend.rows.concat(roPend.rows) };
    }

    // The snapshot is stamped with the time from BEFORE the rows were read; the decision uses
    // the time after. A read that took too long is then refused by the core as too old.
    try { now = ad.clock.now(); } catch (eClock2) { return fail(rep, 'CLOCK_INVALID', 'CLOCK_THREW'); }
    var snapshot = { takenAt: takenAt, stateRev: stateRev, rows: pend.rows };
    var d = core.decide(now, conf.cfg, snapshot, raw, workerId);
    rep.decision = d.action;
    rep.health = d.health; rep.degraded = d.degraded;
    rep.pendingCount = d.pendingCount; rep.newCount = d.newCount;
    rep.childRows = d.childRows; rep.invalidRows = d.invalidRows; rep.duplicateRows = d.duplicateRows;
    if (d.send !== true && d.store !== true) return fail(rep, d.action, d.reason);

    var body = '';
    if (d.send === true) {
      var msg = core.buildMessage(d.summary, conf.cfg);
      if (!msg.ok || typeof msg.text !== 'string' || msg.text === '' || msg.text.length > MESSAGE_MAX_CHARS) return fail(rep, 'MESSAGE_UNBUILDABLE', msg.ok ? 'TEXT' : msg.reason);
      body = JSON.stringify({ text: msg.text });
    }

    if (typeof d.stateRaw !== 'string' || d.stateRaw === '' || d.stateRaw.length > core.MAX_STATE_CHARS) return fail(rep, 'STATE_OVERSIZE', 'NOT_WRITTEN');

    // Compare-and-set: write only if what is stored is still exactly what was decided on.
    try { cur = props.getProperty(key); } catch (eCur) { return fail(rep, 'STATE_READ_FAILED', 'BEFORE_WRITE'); }
    if (!core.sameState(raw, cur)) return fail(rep, 'STATE_CHANGED_UNDER_LOCK', '');

    // REV11 (DA-2): a per-kind TEST slot declared by the adapter (ad.slotGate, TEST only) is claimed
    // here, under the lock, for the kind the core decided, before the state reservation and before
    // any HTTP call. A refused claim writes nothing here and sends nothing; it is reported as outcome
    // TEST_SLOT_REFUSED with the TEST_TWO_KIND_* detail as the reason.
    if (d.send === true && conf.cfg.mode === 'TEST' && ad.slotGate && typeof ad.slotGate.claim === 'function') {
      var slotCode;
      try { slotCode = ad.slotGate.claim(d.reservation, now); } catch (eSlot) { slotCode = 'TEST_TWO_KIND_LEDGER_UNREADABLE'; }
      if (slotCode !== null) return fail(rep, 'TEST_SLOT_REFUSED', typeof slotCode === 'string' ? slotCode : 'TEST_TWO_KIND_LEDGER_UNREADABLE');
    }

    var wrote = true, readOk = true;
    try { props.setProperty(key, d.stateRaw); } catch (eSet) { wrote = false; }
    try { back = props.getProperty(key); } catch (eBack) { readOk = false; }
    var exact = readOk && core.sameState(d.stateRaw, back);

    if (d.send !== true) {
      // Housekeeping only: nothing is sent whether or not it was stored.
      rep.stateWrite = (wrote && exact) ? 'STORED' : (!wrote ? 'WRITE_FAILED' : (!readOk ? 'READBACK_FAILED' : 'NOT_CONFIRMED'));
      return fail(rep, d.action, d.reason);
    }

    t.reservation = d.reservation;
    if (wrote && exact && core.confirmStored(back, d.reservation)) {
      rep.stateWrite = 'STORED';
      rep.reservation = 'STORED';
      t.webhook = conf.webhook;
      t.body = body;
      return true;
    }
    rep.stateWrite = !wrote ? 'WRITE_FAILED' : (!readOk ? 'READBACK_FAILED' : 'NOT_CONFIRMED');
    rep.reservation = abandonInLock(core, props, key, raw, d.reservation);
    return fail(rep, !wrote ? 'STATE_WRITE_FAILED' : (!readOk ? 'READBACK_FAILED' : 'READBACK_MISMATCH'), '');
  }

  // ---------------------------------------------------------------- step 1: begin

  // Returns a ticket. ticket.report is the answer so far; ticket.send says whether send() may
  // make the one HTTP call. The ticket holds the webhook address in memory: do not log a ticket.
  function begin(core, ad) {
    var rep = newReport();
    var t = { report: rep, send: false, sent: false, settled: false, webhook: '', body: '', stateKey: '', reservation: null, outcome: null };
    var conf = readConfig(core, ad.props, rep);
    if (!conf) return t;
    t.stateKey = conf.stateKey;

    var workerId;
    try { workerId = ad.newWorkerId(); } catch (eId) { fail(rep, 'WORKER_ID_UNAVAILABLE', ''); return t; }

    var locked = false;
    try { locked = ad.lock.tryLock(SCAN_LOCK_WAIT_MS) === true; } catch (eLock) { fail(rep, 'LOCK_ERROR', ''); return t; }
    if (!locked) { fail(rep, 'LOCK_BUSY', ''); return t; }

    var armed = false;
    try { armed = scanInLock(core, ad, conf, workerId, t) === true; } catch (eAny) { armed = false; fail(rep, 'INTERNAL_ERROR', 'SCAN'); }
    var released = release(ad.lock);
    if (!released) rep.lockReleaseFailed = true;

    t.send = armed && released;
    if (armed && !released) {
      // The reservation is stored but the lock may still be held: no HTTP call is made. The
      // reservation is settled as NOT_SENT through the ordinary outcome path (cooldown kept).
      fail(rep, 'LOCK_RELEASE_FAILED', '');
      rep.reservation = storeOutcome(core, ad, rep, t.stateKey, t.reservation, NOT_SENT) === 'STORED' ? 'SETTLED_NOT_SENT' : 'UNSETTLED';
    }
    return t;
  }

  // ---------------------------------------------------------------- step 2: send (outside the lock)

  function timedOut(e) {
    try { return !!e && e.kmTimeout === true; } catch (eAny) { return false; }
  }

  // The documented answer to an accepted webhook message carries the name of the new message.
  function acceptedBody(body) {
    if (typeof body !== 'string' || body === '' || body.length > RESPONSE_BODY_MAX_CHARS) return false;
    var o;
    try { o = JSON.parse(body); } catch (eJson) { return false; }
    if (!o || typeof o !== 'object' || isArray(o) || typeof o.name !== 'string') return false;
    return o.name.indexOf('spaces/') === 0 && o.name.indexOf('/messages/') > 0;
  }

  // At most one HTTP call per ticket, and none unless begin() confirmed the reservation and
  // released the lock. The answer is reduced to a class; no text of it is kept.
  function send(core, ad, t) {
    var rep = t.report;
    if (t.send !== true || t.sent === true) return;
    t.sent = true;
    rep.httpCalls = 1;
    var res = null, status = null, bodyText = null, outcome, detail;
    try {
      res = ad.http.post(t.webhook, t.body);
      if (res && typeof res === 'object') { status = res.status; bodyText = res.body; }
      if (!isInt(status)) { detail = 'ODD_RESPONSE'; outcome = { type: 'ODD_RESPONSE' }; }
      else if (status >= 200 && status <= 299) {
        if (acceptedBody(bodyText)) { detail = 'HTTP_2XX'; outcome = { type: 'HTTP', status: status }; }
        else { detail = 'HTTP_2XX_ODD_BODY'; outcome = { type: 'ODD_BODY' }; }
      } else {
        detail = status === 429 ? 'HTTP_429' : ((status >= 400 && status <= 499) ? 'HTTP_4XX' : ((status >= 500 && status <= 599) ? 'HTTP_5XX' : 'HTTP_OTHER'));
        outcome = { type: 'HTTP', status: status };
      }
      if (isInt(status)) rep.httpStatus = status;
    } catch (eHttp) {
      detail = timedOut(eHttp) ? 'TIMEOUT' : 'EXCEPTION';
      outcome = { type: detail };
    }
    // Anything the core does not know as a plain HTTP status is "unknown": counted as told and
    // never sent again as if it had not been.
    var cls = core.classifyOutcome(outcome);
    rep.deliveryDetail = detail;
    rep.delivery = cls === 'OK' ? 'ACCEPTED' : (cls === 'RL' ? 'RATE_LIMITED' : (cls === 'REJ' ? 'REJECTED' : 'UNKNOWN'));
    rep.outcome = 'SEND_' + rep.delivery;
    rep.reason = '';
    t.outcome = outcome;
  }

  // ---------------------------------------------------------------- step 3: settle

  function settle(core, ad, t) {
    if (t.sent !== true || t.settled === true || !t.reservation || !t.outcome) return;
    t.settled = true;
    t.report.outcomeWrite = storeOutcome(core, ad, t.report, t.stateKey, t.reservation, t.outcome);
  }

  function runScan(core, ad) {
    var t = begin(core, ad);
    send(core, ad, t);
    settle(core, ad, t);
    return t.report;
  }

  return {
    MODE_KEY: MODE_KEY,
    SITE_URL_KEY: SITE_URL_KEY,
    SCAN_LOCK_WAIT_MS: SCAN_LOCK_WAIT_MS,
    OUTCOME_LOCK_WAIT_MS: OUTCOME_LOCK_WAIT_MS,
    COLUMNS: COLUMNS.slice(),
    webhookKey: webhookKey,
    mentionKey: mentionKey,
    stateKey: stateKey,
    webhookSpace: webhookSpace,     // R6: the strict address parser, shared with the HTTP adapter candidate
    pendingRows: pendingRows,
    roPendingRows: roPendingRows,   // REV20: shared with the native read-only preview
    begin: begin,
    send: send,
    settle: settle,
    runScan: runScan
  };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = KMChatApprovalWrapper; }
// ===== END assets/specs/candidates/chat-approval-wrapper/chat-approval-wrapper-candidate.js =====

// ===== BEGIN assets/specs/candidates/chat-approval-http-adapter/chat-approval-http-adapter-candidate.js =====
/*
 * Chat approval notifier - HTTP adapter (R6 CANDIDATE, runs against an injected fetch only).
 *
 * STATUS: candidate. This file is not loaded by any page, router, manifest, bundle, trigger or
 * Apps Script project, and it has no caller. It names no Google service. The fetch function is
 * passed in; the only fetch that exists is the stand-in in
 * assets/tests/chat-approval-http-adapter-stub.test.cjs. Nothing here was run against the real
 * fetch service or a real webhook.
 *
 * What it is: the `http` adapter the wrapper (chat-approval-wrapper-candidate.js) expects:
 *   post(url, bodyText) -> { status: <integer>, body: <string> }
 * built around an injected
 *   fetch(url, options) -> response with getResponseCode() and getContentText()
 * (the shape of the Apps Script fetch service response, from its public documentation; not
 * measured here).
 *
 * Rules it keeps:
 *   - DESTINATION. The address must pass the wrapper's strict parser (passed in as
 *     destinationSpace, i.e. KMChatApprovalWrapper.webhookSpace). Anything else: no fetch call,
 *     a refusal is thrown.
 *   - NO REDIRECT. The options always say followRedirects: false. A 3xx answer is returned as
 *     its status with an empty body, so the wrapper classifies it as unknown, never accepted.
 *   - NO HTTP EXCEPTION FOR A STATUS. muteHttpExceptions is on, so a 4xx / 5xx comes back as a
 *     status (the wrapper contract), not as a throw.
 *   - ONE CALL. fetch is called at most once per post(); nothing is retried here.
 *   - NOTHING SECRET GOES UP. Every error thrown upward is a new object with a fixed code word as
 *     its message: no address, no token, no response text, no original error (not even as a
 *     cause). The returned body is never the response text: it is either ACCEPTED_BODY (a fixed
 *     string with the documented shape of an accepted answer, holding no real id) when the
 *     answer was 2xx AND its text had that documented shape, or ''.
 *   - A thrown fetch error is a timeout only when the injected error says kmTimeout === true.
 *     How the real service reports a timeout is NOT VERIFIED; both classes are "unknown" in the
 *     core anyway.
 *   - A refusal thrown here (destination or body) reaches the wrapper as an exception and is
 *     stored as UNKNOWN, not as NOT_SENT: the wrapper does not take an injected adapter's word
 *     that no call was made. Whether it should is an open question, not decided here.
 *
 * Plain ES5, so the same text can later run in Apps Script and in Node.
 */
var KMChatApprovalHttpAdapter = (function () {
  'use strict';

  var BODY_MAX_CHARS = 8200;             // twice the wrapper's 4000-char message cap (JSON escaping) plus the wrapping
  var RESPONSE_BODY_MAX_CHARS = 100000;  // the same cap the wrapper applies
  var ACCEPTED_BODY = '{"name":"spaces/ACCEPTED/messages/ACCEPTED"}';

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function isArray(x) { return Object.prototype.toString.call(x) === '[object Array]'; }

  // A new error that carries a code word and nothing else.
  function refusal(code, isTimeout) {
    var e = new Error(code);
    e.name = 'KMChatHttpError';
    e.kmCode = code;
    if (isTimeout === true) e.kmTimeout = true;
    return e;
  }

  function timedOut(e) {
    try { return !!e && e.kmTimeout === true; } catch (eAny) { return false; }
  }

  // The documented answer to an accepted webhook message carries the name of the new message.
  function acceptedShape(text) {
    if (typeof text !== 'string' || text === '' || text.length > RESPONSE_BODY_MAX_CHARS) return false;
    var o;
    try { o = JSON.parse(text); } catch (eJson) { return false; }
    if (!o || typeof o !== 'object' || isArray(o) || typeof o.name !== 'string') return false;
    return o.name.indexOf('spaces/') === 0 && o.name.indexOf('/messages/') > 0;
  }

  // fetchFn          the injected fetch (url, options) -> response
  // destinationSpace the wrapper's strict parser: address -> Space id, or '' when refused
  function create(fetchFn, destinationSpace) {
    if (typeof fetchFn !== 'function' || typeof destinationSpace !== 'function') throw refusal('ADAPTER_NOT_WIRED');

    function post(url, bodyText) {
      var space;
      try { space = destinationSpace(url); } catch (eParse) { space = ''; }
      if (typeof space !== 'string' || space === '') throw refusal('DESTINATION_REFUSED');
      if (typeof bodyText !== 'string' || bodyText === '' || bodyText.length > BODY_MAX_CHARS) throw refusal('BODY_REFUSED');
      var options = {
        method: 'post',
        contentType: 'application/json; charset=UTF-8',
        payload: bodyText,
        followRedirects: false,
        muteHttpExceptions: true,
        validateHttpsCertificates: true
      };
      var res;
      try { res = fetchFn(url, options); } catch (eFetch) { throw refusal(timedOut(eFetch) ? 'HTTP_TIMEOUT' : 'HTTP_EXCEPTION', timedOut(eFetch)); }
      var status, text = '';
      try { status = res.getResponseCode(); } catch (eCode) { throw refusal('HTTP_ODD_RESPONSE'); }
      if (!isInt(status)) throw refusal('HTTP_ODD_RESPONSE');
      if (status >= 200 && status <= 299) {
        try { text = res.getContentText(); } catch (eText) { text = ''; }
        return { status: status, body: acceptedShape(text) ? ACCEPTED_BODY : '' };
      }
      // 1xx, 3xx (a redirect that was not followed), 4xx, 5xx: the status only.
      return { status: status, body: '' };
    }

    return { post: post };
  }

  return {
    BODY_MAX_CHARS: BODY_MAX_CHARS,
    ACCEPTED_BODY: ACCEPTED_BODY,
    create: create
  };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = KMChatApprovalHttpAdapter; }
// ===== END assets/specs/candidates/chat-approval-http-adapter/chat-approval-http-adapter-candidate.js =====

// ===== BEGIN assets/specs/candidates/chat-approval-native/chat-approval-native-adapter-candidate.js =====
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
// ===== END assets/specs/candidates/chat-approval-native/chat-approval-native-adapter-candidate.js =====
