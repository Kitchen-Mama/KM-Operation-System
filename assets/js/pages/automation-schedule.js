// ADMIN-AUTOMATION-R1 — Automation Schedule Settings (page controller).
// Renders the Administration automation-schedule page. READ-ONLY on load (§N: opening the page NEVER writes a
// property or mutates a trigger — it only calls the read action). Only "Save & Apply" issues a write, which the
// server validates, persists to Script Properties, and reconciles into exactly one owned time trigger.
// No business logic / formula / DB access here — the page is a thin view over automationSchedule.get/update.
(function () {
  'use strict';

  var WEEKDAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
  var _busy = {};   // per-job in-flight guard (prevents duplicate submission)
  var _jobs = {};
  var _shipmentStatusFlight = null;

  function readShipmentStatus() {
    if (_shipmentStatusFlight) return _shipmentStatusFlight;
    var box = el('auto-shipment-run-status'), db = window.KM && window.KM.DB;
    if (!box || !db || typeof db.getShipmentConfirmScanStatus !== 'function') return Promise.resolve(null);
    box.textContent = 'Checking shipment execution status...';
    _shipmentStatusFlight = Promise.resolve().then(function () { return db.getShipmentConfirmScanStatus(); }).then(function (r) {
      if (box !== el('auto-shipment-run-status')) return;
      if (!r || !r.success) { box.textContent = 'Execution status unavailable. No job was started.'; return; }
      var run = r.last_run, live = r.jobs_of_last_run || {};
      var html = '<h4>Automatic Confirm: Last Scan</h4>';
      if (!run) html += '<p>No recorded scan result.</p>';
      else {
        html += '<p>' + esc(run.started_at || run.run_key) + ' | ' + esc(run.finished_at ? 'Scan finished' : 'Scan pending') +
          (run.stopped_reason ? ' | ' + esc(run.stopped_reason) : '') + '</p>';
        html += '<p>Scanned: ' + esc(run.scanned || 0) + ' | Accepted: ' + esc(run.accepted || 0) + ' | Existing: ' + esc(run.existing || 0) +
          ' | Skipped: ' + esc(run.skipped || 0) + ' | Failed: ' + esc(run.failed || 0) + '</p>';
        html += '<p>Scheduled jobs: Completed ' + esc(live.completed || 0) + ' | Pending ' + esc((live.running || 0) + (live.retry_pending || 0)) + ' | Failed ' + esc(live.failed || 0) + '</p>';
        html += '<details><summary>Shipment Results</summary><ul>' + (run.items || []).map(function (x) {
          return '<li>' + esc(x.shipment_id) + ': ' + esc(x.outcome) + ' ' + esc(x.code || '') + (x.reason ? ' (' + esc(x.reason) + ')' : '') + '</li>';
        }).join('') + '</ul></details>';
      }
      if (r.last_skip) html += '<p>Last scan skip: ' + esc(r.last_skip.at || '') + ' ' + esc(r.last_skip.reason || '') + '</p>';
      [['Worker', r.last_worker_run], ['Scheduled Documents', r.last_document_run]].forEach(function (pair) {
        var a = pair[1];
        html += '<h4>' + pair[0] + '</h4><p>' + (a ? esc(a.finished_at || '') + ' | ' + esc(a.business_outcome || '') + ' | Processed: ' + esc(a.processed || 0) +
          (a.pending != null ? ' | Pending: ' + esc(a.pending) : '') + (a.stopped_reason || a.reason ? ' | ' + esc(a.stopped_reason || a.reason) : '') : 'No execution summary from this backend version.') + '</p>';
      });
      box.innerHTML = html;
    }, function () { if (box === el('auto-shipment-run-status')) box.textContent = 'Execution status unavailable. No job was started.'; }).then(function () { _shipmentStatusFlight = null; if (el('auto-shipment-run-status') && box !== el('auto-shipment-run-status')) readShipmentStatus(); });
    return _shipmentStatusFlight;
  }
  window.automationReadShipmentStatus = readShipmentStatus;

  // F1-6B-AUTOMATION-SCHEDULE-UI-GROUPING-R2 — PRESENTATION-ONLY grouping of the automation cards into three visible
  // sections. `members` are the EXISTING registry keys (server view keys) in the exact required display order; this map
  // moves NO runtime ownership to the frontend and duplicates NO registry data — it only decides which server-provided
  // card renders inside which section, and in what order (never alphabetical / never raw iteration order).
  var AUTOMATION_GROUPS = [
    { key: 'shipment', title: 'Shipment', desc: '', members: ['shipmentConfirmScan', 'shipmentDocumentGeneration'] },
    { key: 'source', title: 'Source Data', desc: 'Feeds the planning pipelines below.',
      members: ['amazonImport'] },
    { key: 'inventory', title: 'Inventory Planning', desc: 'Builds inventory gaps, then weekly inventory recommendations.',
      members: ['inventoryGap', 'weeklyInventoryRecommendation'] },
    { key: 'order', title: 'Order Planning', desc: 'Builds order gaps, then monthly order recommendations.',
      members: ['orderPlanningGap', 'monthlyOrderRecommendation'] }
  ];

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function el(id) { return document.getElementById(id); }
  function pad2(n) { return ('0' + n).slice(-2); }

  function twoDigitOptions(max) {
    var o = '';
    for (var i = 0; i <= max; i++) o += '<option value="' + i + '">' + pad2(i) + '</option>';
    return o;
  }

  function weekdayOptions(sel) {
    return WEEKDAYS.map(function (d) {
      var label = d.charAt(0) + d.slice(1).toLowerCase();
      return '<option value="' + d + '"' + (d === sel ? ' selected' : '') + '>' + label + '</option>';
    }).join('');
  }

  // F1-6B — day-of-month options 1–28 (matches the server 1–28 validation so a monthly trigger fires every month).
  function monthDayOptions(sel) {
    var o = '';
    for (var i = 1; i <= 28; i++) o += '<option value="' + i + '"' + (i === sel ? ' selected' : '') + '>' + i + '</option>';
    return o;
  }

  // Build ONE implemented-automation card. Fields are seeded from the server view (human-friendly labels; the
  // technical handler lives only under the Details expander — no Script ID / URL / secret is ever rendered).
  function renderJobCard(job) {
    var label = job.key === 'shipmentConfirmScan' ? 'Automatic Confirm Shipment' :
      (job.key === 'shipmentDocumentGeneration' ? 'Scheduled Shipment Documents' : job.label);
    var statusCls = job.status === 'UNKNOWN' ? 'unknown' : (job.status === 'ENABLED' ? 'enabled' : (job.status === 'COMING_SOON' ? 'coming' : 'disabled'));
    var statusText = job.status === 'UNKNOWN' ? 'Unknown' : (job.status === 'ENABLED' ? 'Enabled' : (job.status === 'COMING_SOON' ? 'Coming Soon' : 'Disabled'));

    if (!job.implemented) {
      return '<div class="auto-card auto-card--coming auto-card--disabled-job" data-key="' + esc(job.key) + '">'
        + '<div class="auto-card__head"><span class="auto-card__name">' + esc(job.label) + '</span>'
        + '<span class="auto-card__status auto-card__status--coming">Coming Soon</span></div>'
        + '<div class="auto-card__body">This automation is not available yet — its handler has not been implemented. It cannot be scheduled until a future release.</div>'
        + '</div>';
    }

    var isWeekly = job.frequency === 'WEEKLY';
    var isMonthly = job.frequency === 'MONTHLY';
    var triggerCls = job.triggerActive ? 'active' : 'inactive';
    var triggerText = job.triggerCount == null ? 'Trigger: Unknown' : (job.triggerActive ? ('Trigger: Active' + (job.triggerCount > 1 ? ' (' + job.triggerCount + ' found — Save & Apply normalizes to one)' : '')) : 'Trigger: None');
    // Frequency options are data-driven: Daily always; Weekly if the job is weekly-capable (or already weekly);
    // Monthly if the job is monthly-capable (or already monthly). Product isolation is by handler, never by frequency.
    var showWeekly = job.weeklyCapable || isWeekly;
    var showMonthly = job.monthlyCapable || isMonthly;

    return '<div class="auto-card" data-key="' + esc(job.key) + '">'
      + '<div class="auto-card__head">'
      +   '<span class="auto-card__name">' + esc(label) + '</span>'
      +   '<span class="auto-card__status auto-card__status--' + statusCls + '">' + statusText + '</span>'
      + '</div>'
      + '<div class="auto-card__grid">'
      +   '<div class="auto-field"><label class="auto-toggle"><input type="checkbox" data-field="enabled"' + (job.enabled ? ' checked' : '') + '> Enabled</label></div>'
      +   '<div class="auto-field"><label>Frequency</label><select data-field="frequency">'
      +     '<option value="DAILY"' + (!isWeekly && !isMonthly ? ' selected' : '') + '>Daily</option>'
      +     (showWeekly ? '<option value="WEEKLY"' + (isWeekly ? ' selected' : '') + '>Weekly</option>' : '')
      +     (showMonthly ? '<option value="MONTHLY"' + (isMonthly ? ' selected' : '') + '>Monthly</option>' : '')
      +   '</select></div>'
      +   '<div class="auto-field auto-field--dow"' + (isWeekly ? '' : ' style="display:none"') + '><label>Day of Week</label><select data-field="dayOfWeek">' + weekdayOptions(job.dayOfWeek || 'MONDAY') + '</select></div>'
      +   '<div class="auto-field auto-field--dom"' + (isMonthly ? '' : ' style="display:none"') + '><label>Day of Month</label><select data-field="dayOfMonth">' + monthDayOptions(job.dayOfMonth || 10) + '</select></div>'
      +   '<div class="auto-field"><label>Target Time (Asia/Taipei)</label><div class="auto-time-inputs">'
      +     '<select data-field="hour">' + twoDigitOptions(23) + '</select><span class="auto-time-colon">:</span>'
      +     '<select data-field="minute">' + twoDigitOptions(59) + '</select></div></div>'
      +   '<div class="auto-field"><label>Timezone</label><span class="auto-tz">Asia/Taipei</span></div>'
      + '</div>'
      + '<div class="auto-card__foot">'
      +   '<span class="auto-card__trigger auto-card__trigger--' + triggerCls + '">' + esc(triggerText) + '</span>'
      +   '<span class="auto-card__meta">Last updated: ' + (job.lastUpdatedAt ? esc(job.lastUpdatedAt) : '—') + '</span>'
      +   '<span class="auto-card__msg' + (job.available === false ? ' auto-card__msg--err' : '') + '" data-role="msg">' +
          (job.available === false ? esc(friendlyError(job.unavailableReason || 'LIVE_CONFIRM_UNAVAILABLE')) : '') + '</span>'
      +   '<button type="button" class="auto-btn" data-role="save" onclick="automationSaveJob(\'' + esc(job.key) + '\')">Save &amp; Apply</button>'
      + '</div>'
      + '<details class="auto-details"><summary>Details</summary><div class="auto-details__body">Handler: <code>' + esc(job.details && job.details.handler ? job.details.handler : 'n/a') + '</code></div></details>'
      + '</div>';
  }

  function selectVal(card, field, val) {
    var e = card.querySelector('[data-field="' + field + '"]');
    if (e) e.value = String(val);
  }

  // Build the three grouped sections (real DOM containers, not headings between flat siblings). Each group renders its
  // member cards inside its own .automation-group__cards container, in the mapped order. A card whose key is NOT in the
  // presentation map (e.g. a future automation) is never dropped — it falls into an "Other" group so nothing vanishes.
  // Empty groups are omitted (§11). Returns '' when there are no jobs (caller shows the empty-state).
  function renderGroupsHtml(jobs) {
    var byKey = {}; (jobs || []).forEach(function (j) { byKey[j.key] = j; });
    var placed = {}, html = '';
    AUTOMATION_GROUPS.forEach(function (g) {
      var cards = g.members.map(function (k) { var j = byKey[k]; if (!j) return ''; placed[k] = 1; return renderJobCard(j); }).filter(Boolean);
      if (!cards.length) return;   // §11 — no empty group panel
      html += '<section class="automation-group automation-group--' + esc(g.key) + '" data-group="' + esc(g.key) + '">'
        + '<header class="automation-group__head">'
        + '<h3 class="automation-group__title">' + esc(g.title) + '</h3>'
        + '<p class="automation-group__desc">' + esc(g.desc) + '</p>'
        + '</header>'
        + '<div class="automation-group__cards">' + cards.join('') + '</div>'
        + '</section>';
    });
    var leftovers = (jobs || []).filter(function (j) { return !placed[j.key]; });
    if (leftovers.length) {
      html += '<section class="automation-group automation-group--other" data-group="other">'
        + '<header class="automation-group__head"><h3 class="automation-group__title">Other</h3></header>'
        + '<div class="automation-group__cards">' + leftovers.map(renderJobCard).join('') + '</div>'
        + '</section>';
    }
    return html;
  }

  function render(view) {
    var host = el('auto-sched-cards');
    if (!host) return;
    var jobs = (view && view.jobs) || [];
    _jobs = {};
    jobs.forEach(function (job) { _jobs[job.key] = job; });
    // S4-R6 §7 — a PROVEN empty list, told apart from a failed read by its own state. The grouped
    // render stays ONE statement: F1-6B-R2 rule H reads this line to prove the flat jobs.map list is
    // gone, and there is no reason for a state repair to cost that rule its anchor.
    host.innerHTML = renderGroupsHtml(jobs);
    if (!host.innerHTML) _autoSchedState('EMPTY', 'No automations configured.');
    if (_jobs.shipmentConfirmScan || _jobs.shipmentDocumentGeneration) host.innerHTML += '<section style="border-top:1px solid #CBD5E1;margin-top:16px;padding-top:12px;overflow-wrap:anywhere;"><h3>Shipment Execution Results</h3><button type="button" style="padding:6px 10px;border:1px solid #CBD5E1;border-radius:4px;background:#fff;color:#334155;" onclick="automationReadShipmentStatus()">Check Status</button><div id="auto-shipment-run-status" role="status" aria-live="polite"></div></section>';

    // Seed the hour/minute/day selects (option lists are static; set the current value per card).
    jobs.forEach(function (job) {
      if (!job.implemented) return;
      var card = host.querySelector('.auto-card[data-key="' + job.key + '"]');
      if (!card) return;
      selectVal(card, 'hour', job.hour);
      selectVal(card, 'minute', job.minute);
      var enabledControl = card.querySelector('[data-field="enabled"]');
      if (enabledControl) enabledControl.indeterminate = job.enabled == null;
      if (job.dayOfWeek) selectVal(card, 'dayOfWeek', job.dayOfWeek);
      if (job.dayOfMonth != null) selectVal(card, 'dayOfMonth', job.dayOfMonth);
      if (job.available === false || (job.key !== 'shipmentConfirmScan' && job.key !== 'shipmentDocumentGeneration')) {
        Array.prototype.forEach.call(card.querySelectorAll('input,select,button'), function (control) { control.disabled = true; });
      }
      // Toggle the day-of-week / day-of-month field when frequency changes (WEEKLY → dow, MONTHLY → dom, else none).
      var freq = card.querySelector('[data-field="frequency"]');
      if (freq) freq.addEventListener('change', function () {
        var dow = card.querySelector('.auto-field--dow'), dom = card.querySelector('.auto-field--dom');
        if (dow) dow.style.display = (freq.value === 'WEEKLY') ? '' : 'none';
        if (dom) dom.style.display = (freq.value === 'MONTHLY') ? '' : 'none';
      });
    });

    renderWarnings(view && view.warnings);
    if (_jobs.shipmentConfirmScan || _jobs.shipmentDocumentGeneration) readShipmentStatus();
  }

  function renderWarnings(warnings) {
    var box = el('auto-sched-warnings');
    if (!box) return;
    if (!warnings || !warnings.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = warnings.map(function (w) { return '<div class="auto-sched-warn">⚠ ' + esc(w.message) + '</div>'; }).join('');
  }

  function readCardConfig(card) {
    function v(field) { var e = card.querySelector('[data-field="' + field + '"]'); return e ? e.value : null; }
    function checked(field) { var e = card.querySelector('[data-field="' + field + '"]'); return !!(e && e.checked); }
    var cfg = { enabled: checked('enabled'), frequency: v('frequency'), hour: parseInt(v('hour'), 10), minute: parseInt(v('minute'), 10) };
    if (cfg.frequency === 'WEEKLY') cfg.dayOfWeek = v('dayOfWeek');
    if (cfg.frequency === 'MONTHLY') cfg.dayOfMonth = parseInt(v('dayOfMonth'), 10);
    return cfg;
  }

  function setMsg(card, text, kind) {
    var m = card.querySelector('[data-role="msg"]');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'auto-card__msg' + (kind ? ' auto-card__msg--' + kind : '');
  }

  // Save & Apply — validate on the server, persist, reconcile ONE trigger, then re-render from the truthful result.
  function saveJob(key) {
    if (_busy[key]) return;                    // §10 disable duplicate submission
    var host = el('auto-sched-cards');
    var card = host && host.querySelector('.auto-card[data-key="' + key + '"]');
    if (!card) return;
    var btn = card.querySelector('[data-role="save"]');
    if (key !== 'shipmentConfirmScan' && key !== 'shipmentDocumentGeneration') return;
    if (!_jobs[key] || _jobs[key].available === false) {
      setMsg(card, friendlyError(_jobs[key] && _jobs[key].unavailableReason || 'LIVE_CONFIRM_UNAVAILABLE'), 'err');
      return;
    }
    if (!(window.KM && window.KM.DB && typeof window.KM.DB.updateAutomationSchedule === 'function')) {
      setMsg(card, 'Automation API is unavailable.', 'err');
      return;
    }
    _busy[key] = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    setMsg(card, '', null);
    var cfg = readCardConfig(card);

    Promise.resolve(window.KM.DB.updateAutomationSchedule({ key: key, config: cfg })).then(function (res) {
      if (res && res.success && res.data) {
        var updated = null;
        (res.data.jobs || []).forEach(function (j) { if (j.key === key) updated = j; });
        if (!updated || updated.available === false || updated.enabled !== cfg.enabled || updated.frequency !== cfg.frequency ||
            updated.hour !== cfg.hour || updated.minute !== cfg.minute ||
            (cfg.enabled ? updated.triggerCount !== 1 : updated.triggerCount !== 0)) {
          setMsg(card, friendlyError('SCHEDULE_READBACK_UNCONFIRMED'), 'err');
          if (btn) { btn.disabled = false; btn.textContent = 'Save & Apply'; }
          return;
        }
        var timeLabel = updated ? (pad2(updated.hour) + ':' + pad2(updated.minute)) : '';
        var trig = (updated && updated.triggerActive) ? 'Active' : 'None';
        render(res.data);   // re-render truthful state (trigger status, last-updated, warnings) for all cards
        var card2 = host.querySelector('.auto-card[data-key="' + key + '"]');
        if (card2) setMsg(card2, 'Schedule updated. Target time: ' + timeLabel + ' Asia/Taipei · Trigger: ' + trig, 'ok');
      } else {
        // User-safe message only; keep the technical error in the console / response metadata (§10).
        var code = updateErrorCode(res && res.errors && res.errors[0] || res && res.error || res);
        try { console.warn('[AutomationSchedule] update failed', res && res.error); } catch (e) {}
        setMsg(card, friendlyError(code), 'err');
        if (btn) { btn.disabled = false; btn.textContent = 'Save & Apply'; }
      }
    }).catch(function (err) {
      try { console.warn('[AutomationSchedule] update error', err); } catch (e) {}
      setMsg(card, friendlyError(updateErrorCode(err)), 'err');
      if (btn) { btn.disabled = false; btn.textContent = 'Save & Apply'; }
    }).then(function () { _busy[key] = false; });
  }

  function updateErrorCode(error) {
    var candidates = error ? [error.apiCode, error.code, error.transport && error.transport.code,
      error.details && error.details.code, error.message] : [];
    for (var i = 0; i < candidates.length; i++) {
      if (typeof candidates[i] === 'string' && /^[A-Z][A-Z0-9_]{2,79}$/.test(candidates[i])) return candidates[i];
    }
    return 'UPDATE_FAILED';
  }

  function friendlyError(code) {
    switch (code) {
      case 'LIVE_CONFIRM_DISABLED': return 'Live Confirm is not installed or is disabled. Verify its installation before enabling a schedule. (' + code + ')';
      case 'LIVE_CONFIRM_BINDING_MISMATCH':
      case 'LIVE_CONFIRM_UNAVAILABLE': return 'Live Confirm readiness could not be verified. Check the Live installation and deployment. (' + code + ')';
      case 'PRODUCTION_ACTION_NOT_ENABLED': return 'This page has an older Live configuration. Open the latest Live release and sign in again. (' + code + ')';
      case 'DEPLOYMENT_ACTION_MISMATCH':
      case 'DEPLOYMENT_CONTRACT_MISMATCH':
      case 'PRODUCTION_ALLOCATION_EDIT_BACKEND_UPDATE_REQUIRED': return 'The deployed Live backend does not support this schedule update. Verify the Live GS deployment. (' + code + ')';
      case 'SCHEDULE_READBACK_UNCONFIRMED':
      case 'SCHEDULE_READBACK_FAILED':
      case 'LIVE_SCHEDULE_UPDATE_FAILED': return 'The schedule update was not confirmed. Reload schedules and check saved settings before saving again. (' + code + ')';
      case 'LIVE_SCHEDULE_RECONCILIATION_REQUIRED': return 'Settings were saved, but trigger reconciliation or readback needs review. Do not save again until the current schedule is checked. (' + code + ')';
      case 'LIVE_SCHEDULE_OUTCOME_UNKNOWN': return 'The saved schedule is unknown. Check the read-only Live diagnostic before another update. (' + code + ')';
      case 'LIVE_SCHEDULE_TRIGGER_RECONCILIATION_REQUIRED': return 'Timer cleanup could not be confirmed. Check the read-only Live diagnostic before another update. (' + code + ')';
      case 'LIVE_SCHEDULE_READBACK_UNAVAILABLE':
      case 'LIVE_SCHEDULE_CONFIG_UNREADABLE':
      case 'LIVE_SCHEDULE_CONFIG_INVALID':
      case 'LIVE_SCHEDULE_TRIGGER_READ_FAILED':
      case 'LIVE_SCHEDULE_VIEW_UNAVAILABLE':
      case 'LIVE_SCHEDULE_TRIGGER_INVENTORY_UNAVAILABLE': return 'Schedule status is unknown because its settings could not be read. Verify the Live diagnostic before enabling it. (' + code + ')';
      case 'SCHEDULE_BUSY': return 'Another schedule update is running. Check saved settings after it finishes. (' + code + ')';
      case 'WEEKLY_RECOMMENDATION_NOT_AVAILABLE': return 'This automation is not available yet and cannot be enabled.';
      case 'INVALID_TIME': return 'Please enter a valid target time.';
      case 'INVALID_DAY_OF_WEEK': return 'Please choose a day of the week for a weekly schedule.';
      case 'INVALID_DAY_OF_MONTH': return 'Please choose a day of the month (1–28) for a monthly schedule.';
      case 'INVALID_FREQUENCY': return 'Please choose Daily, Weekly or Monthly.';
      case 'NOT_AUTHORIZED': return 'You are not authorized to change automation schedules.';
      default: return 'The schedule update was not confirmed. Check saved settings before retrying. (' + updateErrorCode({ code: code }) + ')';
    }
  }

  // S4-R6 §7 — FOUR STATES WERE WEARING ONE CLASS.
  //
  // `auto-sched-loading` was the presentation for LOADING, for "API unavailable", for a failed read and
  // for "No automations configured." Four different things a user needs to tell apart, rendered as the
  // same grey box — and nothing in the DOM distinguished them either, so a probe reading the page could
  // not say whether it was still loading or had given up. That is how this page registered as permanently
  // loading: the failure message is styled, and named, as a loading message.
  //
  // Each state now carries its own class and a `data-state`, and the failure carries `role="alert"` plus
  // the reason and a Retry. Nothing about the schedule data, the cadence or the write path changes.
  function _autoSchedState(state, html, extra) {
    var host = el('auto-sched-cards');
    if (!host) return;
    var cls = { LOADING: 'auto-sched-loading', EMPTY: 'auto-sched-empty',
      FAILED: 'auto-sched-error', UNAVAILABLE: 'auto-sched-error' }[state] || 'auto-sched-loading';
    host.innerHTML = '<div class="' + cls + '" data-state="' + state + '"' +
      ((state === 'FAILED' || state === 'UNAVAILABLE') ? ' role="alert"' : '') + '>' +
      html + (extra || '') + '</div>';
  }
  function _autoSchedEsc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function _autoSchedReason(err, res) {
    try {
      if (err && window.KM && window.KM.transport && typeof window.KM.transport.errorLine === 'function') {
        return window.KM.transport.errorLine(err);
      }
    } catch (e) {}
    if (err) return String((err && err.message) || err);
    var e2 = res && res.error;
    if (!e2) return 'The server did not say why.';
    return String(e2.message || e2.code || e2);
  }
  // ONE new read per press; the button is replaced by the LOADING state before the read is issued, so a
  // second press cannot stack a second request.
  function autoSchedRetry() { loadAndRender(); }
  window.autoSchedRetry = autoSchedRetry;

  function loadAndRender() {
    _autoSchedState('LOADING', 'Loading automation schedules\u2026');
    snapSchedLoad();   // FULL-DISPLAY-CACHE-1: independent read-only card; its failure never blocks the other schedules
    if (!(window.KM && window.KM.DB && typeof window.KM.DB.getAutomationSchedule === 'function')) {
      _autoSchedState('UNAVAILABLE', '<strong>The automation API is not available on this page.</strong>' +
        '<br>Nothing is shown in place of the schedules that were not read.');
      return;
    }
    Promise.resolve(window.KM.DB.getAutomationSchedule()).then(function (res) {
      if (res && res.success && res.data) { render(res.data); }
      else {
        try { console.warn('[AutomationSchedule] load failed', res && res.error); } catch (e) {}
        _autoSchedState('FAILED', '<strong>Could not load automation schedules.</strong><br>' +
          _autoSchedEsc(_autoSchedReason(null, res)) +
          '<br>This is a read failure, not a proven-empty schedule list. ',
          '<button type="button" class="btn btn-secondary" onclick="autoSchedRetry()" style="margin-top:8px;">Retry</button>');
      }
    }).catch(function (err) {
      try { console.warn('[AutomationSchedule] load error', err); } catch (e) {}
      _autoSchedState('FAILED', '<strong>Could not load automation schedules.</strong><br>' +
        _autoSchedEsc(_autoSchedReason(err, null)) +
        '<br>This is a read failure, not a proven-empty schedule list. ',
        '<button type="button" class="btn btn-secondary" onclick="autoSchedRetry()" style="margin-top:8px;">Retry</button>');
    });
  }

  function ensureMarkup() {
    if (document.getElementById('automation-schedule-section')) return Promise.resolve(true);
    if (window.KM && window.KM.partialLoader && window.KM.partialLoader.loadPartial) {
      return window.KM.partialLoader
        .loadPartial('automation-schedule', 'assets/html/pages/automation-schedule.html', '#automation-schedule-mount')
        .then(function () { return true; })
        .catch(function (err) { try { console.warn('[AutomationSchedule] partial load failed:', err); } catch (e) {} return false; });
    }
    return Promise.resolve(false);
  }

  // ---- FULL-DISPLAY-CACHE-1: Site Inventory Snapshot daily schedule ----
  var SNAP_TZ = 'Asia/Taipei';
  var _snap = { view: null, busy: false, locked: false, seq: 0 };
  // Pure: validate an operator-entered time. Whole hour 0-23 and minute 0-59 only.
  function snapValidateTime(hour, minute) {
    function whole(v, max) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0 && v <= max; }
    if (!whole(hour, 23)) return 'INVALID_HOUR';
    if (!whole(minute, 59)) return 'INVALID_MINUTE';
    return null;
  }
  // Pure: what the card may claim from a server view. Never trusts a default: enabled needs the stored setting AND
  // exactly one installed daily trigger at the stored time.
  function snapViewModel(v) {
    v = v || {};
    var s = v.schedule || {}, t = v.triggers || {};
    var readable = t.readable === true && typeof t.daily === 'number' && typeof t.continuation === 'number' && s.readable !== false;
    var stored = s.stored === true;
    var health, status;
    if (!readable) { health = 'UNREADABLE'; status = 'UNKNOWN'; }
    else if (t.daily > 1) { health = 'DUPLICATE'; status = 'UNKNOWN'; }
    else if (stored && s.enabled === true && t.daily === 0) { health = 'STORED_ONLY'; status = 'NOT_INSTALLED'; }
    else if (t.daily === 1 && !(stored && s.enabled === true)) { health = 'UNMANAGED_TRIGGER'; status = 'UNKNOWN'; }
    else if (t.daily === 1 && t.dailyAtStoredTime === false) { health = 'TIME_MISMATCH'; status = 'UNKNOWN'; }
    else if (t.daily === 1) { health = 'OK'; status = 'ENABLED'; }
    else if (!stored) { health = 'MISSING'; status = 'DISABLED'; }
    else { health = 'OK'; status = 'DISABLED'; }
    return { status: status, health: health, stored: stored, hour: stored ? s.hour : null, minute: stored ? s.minute : null,
      daily: readable ? t.daily : null, continuation: readable ? t.continuation : null, canUpdate: v.canUpdate === true,
      lastRun: v.lastRun || null, upstream: v.upstream || null, upstreamLast: v.upstreamLast || null,
      downstream: v.downstream || null, writePolicy: typeof v.writePolicy === 'string' ? v.writePolicy : null };
  }
  // Pure: does the server's readback prove what was asked? Returns null when proven, else a reason code.
  function snapVerifyReadback(asked, res) {
    if (!res || res.success !== true || !res.data) return 'NO_SUCCESSFUL_ANSWER';
    var d = res.data;
    if (d.outcome !== 'APPLIED') return 'OUTCOME_' + String(d.outcome || 'MISSING');
    var m = snapViewModel(d.view);
    if (m.health === 'UNREADABLE') return 'READBACK_UNREADABLE';
    if (!m.stored || m.hour !== asked.hour || m.minute !== asked.minute) return 'READBACK_SETTING_DIFFERS';
    if (asked.enabled ? !(m.status === 'ENABLED' && m.daily === 1) : !(m.status === 'DISABLED' && m.daily === 0)) return 'READBACK_TRIGGER_DIFFERS';
    return null;
  }
  function snapHealthText(m) {
    switch (m.health) {
      case 'OK': return m.status === 'ENABLED' ? 'Trigger: Active (1 daily)' : 'Trigger: None';
      case 'STORED_ONLY': return 'Saved as enabled, but no daily trigger is installed. It will not run.';
      case 'DUPLICATE': return 'Trigger: ' + m.daily + ' daily triggers found. Save & Apply keeps exactly one.';
      case 'UNMANAGED_TRIGGER': return 'A daily trigger exists without a saved enabled setting. Save & Apply to confirm or remove it.';
      case 'TIME_MISMATCH': return 'The installed trigger does not match the saved time. Save & Apply to align it.';
      case 'MISSING': return 'No saved setting and no daily trigger.';
      default: return 'Trigger state could not be read. Nothing is assumed.';
    }
  }
  // FULL-DISPLAY-CACHE-2: the downstream (recommendation) gate as the server reports it. Text only; nothing is assumed.
  function snapDownText(m) {
    var d = m && m.downstream;
    if (!d) return ' Recommendation gate not reported.';
    var t = ' Recommendations: ' + esc(d.gate || 'wait for a fully published snapshot') + '; waits up to ' + esc(d.maxDeferrals) + ' \u00d7 ' + esc(d.deferMinutes) + ' min.';
    if (d.entryPointsWired !== true) t += ' Not yet connected to the recommendation jobs (pending a separate backend change).';
    var last = d.last || {};
    Object.keys(last).sort().forEach(function (p) {
      var r = last[p]; if (!r || !r.decision) return;
      t += ' ' + esc(p) + ' last ' + esc(r.date || '') + ': ' + esc(r.decision) + (r.code ? ' (' + esc(r.code) + ')' : '') + '.';
    });
    return t;
  }
  function snapWriteNote(m) {
    if (m.canUpdate) return '';
    if (m.writePolicy === 'DENIED_PENDING_OWNER') return 'Read only: changing the Snapshot schedule is not enabled yet (pending the Owner\'s decision on who may change it).';
    return 'This account cannot change the Snapshot schedule.';
  }
  function snapMount() {
    var m = el('auto-snap-sched');
    if (m) return m;
    var host = el('auto-sched-cards');
    if (!host || !host.parentNode) return null;
    m = document.createElement('div'); m.id = 'auto-snap-sched';
    host.parentNode.insertBefore(m, host.nextSibling);
    return m;
  }
  function snapRender(m, note, noteKind) {
    var mount = snapMount(); if (!mount) return;
    var head = '<section class="automation-group automation-group--snapshot" data-group="snapshot"><header class="automation-group__head">'
      + '<h3 class="automation-group__title">Site Inventory Snapshot</h3>'
      + '<p class="automation-group__desc">Daily published allocation snapshot (overseas, factory CN / TW). Runs after the day\'s Inventory Gap and Order Planning Gap are both complete; recommendations wait for a fully published snapshot. Never moves other jobs.</p></header>'
      + '<div class="automation-group__cards">';
    var tail = '</div></section>';
    if (!m) { mount.innerHTML = head + '<div class="auto-card" data-key="siteAllocationSnapshot"><div class="auto-card__body" data-role="snap-body">' + esc(note || 'Loading\u2026') + '</div></div>' + tail; return; }
    var statusCls = m.status === 'ENABLED' ? 'enabled' : (m.status === 'UNKNOWN' ? 'unknown' : 'disabled');
    var statusText = { ENABLED: 'Enabled', DISABLED: 'Disabled', NOT_INSTALLED: 'Not installed', UNKNOWN: 'Unknown' }[m.status] || 'Unknown';
    var lr = m.lastRun;
    var lastRun = lr ? (esc(lr.state || 'UNKNOWN') + (lr.finishedAt || lr.startedAt ? ' \u00b7 ' + esc(lr.finishedAt || lr.startedAt) : '') + (lr.code ? ' (' + esc(lr.code) + ')' : '')) : '\u2014';
    var up = m.upstream ? ('After ' + esc(m.upstream.after || 'Order Planning Gap') + '; waits up to ' + esc(m.upstream.maxDeferrals) + ' \u00d7 ' + esc(m.upstream.deferMinutes) + ' min, then records the gap as not complete and publishes nothing.') : 'Upstream rule not reported.';
    var ul = m.upstreamLast;
    if (ul && ul.decision) up += ' Last check ' + esc(ul.date || '') + ': ' + esc(ul.decision) + (ul.code ? ' (' + esc(ul.code) + ')' : '') + (typeof ul.attempts === 'number' ? ', deferrals ' + esc(ul.attempts) : '') + '.';
    var cont = m.continuation ? ' \u00b7 a run is continuing (' + m.continuation + ' continuation trigger' + (m.continuation > 1 ? 's' : '') + '); changing the time does not stop it.' : '';
    mount.innerHTML = head + '<div class="auto-card" data-key="siteAllocationSnapshot">'
      + '<div class="auto-card__head"><span class="auto-card__name">Daily Snapshot</span><span class="auto-card__status auto-card__status--' + statusCls + '">' + statusText + '</span></div>'
      + '<div class="auto-card__grid">'
      +   '<div class="auto-field"><label class="auto-toggle"><input type="checkbox" data-field="enabled"' + (m.status === 'ENABLED' ? ' checked' : '') + '> Enabled</label></div>'
      +   '<div class="auto-field"><label>Frequency</label><span>Daily</span></div>'
      +   '<div class="auto-field"><label>Target Time (Asia/Taipei)</label><div class="auto-time-inputs"><select data-field="hour">' + twoDigitOptions(23) + '</select><span class="auto-time-colon">:</span><select data-field="minute">' + twoDigitOptions(59) + '</select></div></div>'
      +   '<div class="auto-field"><label>Timezone</label><span class="auto-tz">' + SNAP_TZ + '</span></div>'
      + '</div>'
      + '<div class="auto-card__foot">'
      +   '<span class="auto-card__trigger auto-card__trigger--' + (m.status === 'ENABLED' ? 'active' : 'inactive') + '" data-role="snap-health">' + esc(snapHealthText(m)) + esc(cont) + '</span>'
      +   '<span class="auto-card__meta">Last run: ' + lastRun + '</span>'
      +   '<span class="auto-card__msg' + (noteKind ? ' auto-card__msg--' + noteKind : '') + '" data-role="msg">' + esc(note || snapWriteNote(m)) + '</span>'
      +   '<button type="button" class="auto-btn" data-role="snap-recheck" onclick="automationSnapRecheck()">Check Status</button>'
      +   '<button type="button" class="auto-btn" data-role="save" onclick="automationSnapSave()">Save &amp; Apply</button>'
      + '</div>'
      + '<details class="auto-details"><summary>Details</summary><div class="auto-details__body">' + up + snapDownText(m) + '</div></details>'
      + '</div>' + tail;
    var card = mount.querySelector('.auto-card');
    selectVal(card, 'hour', m.hour == null ? 14 : m.hour);
    selectVal(card, 'minute', m.minute == null ? 0 : m.minute);
    var save = card.querySelector('[data-role="save"]');
    if (!m.canUpdate || _snap.locked || _snap.busy) Array.prototype.forEach.call(card.querySelectorAll('input,select,[data-role="save"]'), function (c) { c.disabled = true; });
    if (save && _snap.busy) save.textContent = 'Saving\u2026';
  }
  function snapRefused(res) {
    var code = updateErrorCode(res && res.errors && res.errors[0] || res && res.error || res);
    return /UNKNOWN_ACTION|NOT_ENABLED|NOT_ALLOWED|POLICY|BLOCKED|UNSUPPORTED/.test(code) ? 'NOT_ENABLED_BY_BACKEND' : code;
  }
  // READ ONLY. One request; a newer read supersedes an older answer.
  function snapSchedLoad() {
    var my = ++_snap.seq;
    _snap.view = null;
    snapRender(null, 'Loading Snapshot schedule\u2026');
    if (!(window.KM && window.KM.DB && typeof window.KM.DB.getSiteAllocationSnapshotSchedule === 'function')) {
      snapRender(null, 'The Snapshot schedule API is not available on this page. Nothing is assumed about its trigger.');
      return Promise.resolve(null);
    }
    return Promise.resolve(window.KM.DB.getSiteAllocationSnapshotSchedule()).then(function (res) {
      if (my !== _snap.seq) return null;
      if (res && res.success && res.data) { _snap.locked = false; _snap.view = snapViewModel(res.data); snapRender(_snap.view); return _snap.view; }
      var code = snapRefused(res);
      snapRender(null, code === 'NOT_ENABLED_BY_BACKEND'
        ? 'The Snapshot schedule is not enabled by the backend yet. Its trigger state is unknown here; nothing was installed or changed.'
        : 'Could not read the Snapshot schedule (' + code + '). This is a read failure, not a disabled schedule.');
      return null;
    }, function (err) {
      if (my !== _snap.seq) return null;
      snapRender(null, 'Could not read the Snapshot schedule (' + updateErrorCode(err) + '). This is a read failure, not a disabled schedule.');
      return null;
    });
  }
  function snapRecheck() { if (!_snap.busy) snapSchedLoad(); }
  // Explicit Save: one update, then readback verification. No retry on any outcome.
  function snapSave() {
    if (_snap.busy || _snap.locked || !_snap.view || !_snap.view.canUpdate) return Promise.resolve(null);
    var mount = el('auto-snap-sched'), card = mount && mount.querySelector('.auto-card');
    if (!card) return Promise.resolve(null);
    function v(f) { var e = card.querySelector('[data-field="' + f + '"]'); return e ? e.value : null; }
    var enabledEl = card.querySelector('[data-field="enabled"]');
    var asked = { enabled: !!(enabledEl && enabledEl.checked), hour: parseInt(v('hour'), 10), minute: parseInt(v('minute'), 10) };
    var bad = snapValidateTime(asked.hour, asked.minute);
    if (bad) { setMsg(card, 'Invalid time (' + bad + ').', 'err'); return Promise.resolve(null); }
    if (!(window.KM && window.KM.DB && typeof window.KM.DB.updateSiteAllocationSnapshotSchedule === 'function')) { setMsg(card, 'The Snapshot schedule API is unavailable.', 'err'); return Promise.resolve(null); }
    // FULL-DISPLAY-CACHE-3: only a signed-in user may save (existing public surface; no token is read). Fail closed.
    var signedIn = false;
    try { var pa = window.KM && window.KM.passwordAccess; signedIn = !!(pa && typeof pa.isSignedIn === 'function' && pa.isSignedIn() === true); } catch (e) { signedIn = false; }
    if (!signedIn) { setMsg(card, 'Sign in required. Nothing was sent.', 'err'); return Promise.resolve('NOT_SIGNED_IN'); }
    _snap.busy = true; _snap.seq++;
    snapRender(_snap.view, 'Saving\u2026');
    return Promise.resolve(window.KM.DB.updateSiteAllocationSnapshotSchedule(asked)).then(function (res) {
      _snap.busy = false;
      var why = snapVerifyReadback(asked, res);
      if (!why) { _snap.view = snapViewModel(res.data.view); snapRender(_snap.view, 'Saved. Daily at ' + pad2(asked.hour) + ':' + pad2(asked.minute) + ' ' + SNAP_TZ + ' \u00b7 ' + (asked.enabled ? 'trigger verified' : 'no daily trigger'), 'ok'); return 'APPLIED'; }
      if (res && res.success === false) {
        var code = snapRefused(res);
        if (res.zero_write === true) {   // FULL-DISPLAY-CACHE-3: the server states nothing was written
          snapRender(_snap.view, code === 'NOT_ENABLED_BY_BACKEND' ? 'The backend refused: Snapshot schedule changes are not enabled. Nothing was changed.' : 'Refused (' + code + '). Nothing was changed.', 'err');
          return 'REFUSED';
        }
        if (code === 'NOT_ENABLED_BY_BACKEND' || code === 'NOT_AUTHORIZED' || code === 'FORBIDDEN' || code === 'INVALID_HOUR' || code === 'INVALID_MINUTE') {
          snapRender(_snap.view, code === 'NOT_ENABLED_BY_BACKEND' ? 'The backend refused: Snapshot schedule changes are not enabled. Nothing was changed.' : 'Refused (' + code + '). Nothing was changed.', 'err');
          return 'REFUSED';
        }
      }
      _snap.locked = true;
      var view = res && res.data && res.data.view ? snapViewModel(res.data.view) : _snap.view;
      snapRender(view, 'The result could not be confirmed (' + why + '). The schedule may be partly applied. Press Check Status before trying again.', 'err');
      return 'UNCONFIRMED';
    }, function (err) {
      _snap.busy = false; _snap.locked = true;
      snapRender(_snap.view, 'No answer from the server (' + updateErrorCode(err) + '). The schedule may or may not have changed. Press Check Status before trying again.', 'err');
      return 'UNCONFIRMED';
    });
  }
  window.automationSnapSave = snapSave;
  window.automationSnapRecheck = snapRecheck;
  window.KMSnapshotSchedule = { validateTime: snapValidateTime, viewModel: snapViewModel, verifyReadback: snapVerifyReadback, load: snapSchedLoad, save: snapSave, recheck: snapRecheck, _state: function () { return { busy: _snap.busy, locked: _snap.locked, view: _snap.view }; } };

  // Inline handler bridge.
  window.automationSaveJob = saveJob;
  window.initAutomationSchedulePage = loadAndRender;

  if (window.KM && window.KM.lifecycle) {
    KM.lifecycle.register('automation-schedule-section', {
      mount: function () {
        ensureMarkup().then(function () {
          var sec = document.getElementById('automation-schedule-section');
          if (sec) sec.classList.add('active');
          loadAndRender();   // READ-ONLY — never writes on mount
        });
      },
      unmount: function () {}
    });
  }
})();
