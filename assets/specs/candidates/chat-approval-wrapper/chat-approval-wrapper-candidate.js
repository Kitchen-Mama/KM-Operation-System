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
