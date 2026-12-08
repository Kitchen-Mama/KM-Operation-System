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
