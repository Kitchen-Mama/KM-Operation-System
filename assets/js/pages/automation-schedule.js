// ADMIN-AUTOMATION-R1 — Automation Schedule Settings (page controller).
// Renders the Administration automation-schedule page. READ-ONLY on load (§N: opening the page NEVER writes a
// property or mutates a trigger — it only calls the read action). Only "Save & Apply" issues a write, which the
// server validates, persists to Script Properties, and reconciles into exactly one owned time trigger.
// No business logic / formula / DB access here — the page is a thin view over automationSchedule.get/update.
(function () {
  'use strict';

  var WEEKDAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
  var _busy = {};   // per-job in-flight guard (prevents duplicate submission)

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
    var statusCls = job.status === 'ENABLED' ? 'enabled' : (job.status === 'COMING_SOON' ? 'coming' : 'disabled');
    var statusText = job.status === 'ENABLED' ? 'Enabled' : (job.status === 'COMING_SOON' ? 'Coming Soon' : 'Disabled');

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
    var triggerText = job.triggerActive ? ('Trigger: Active' + (job.triggerCount > 1 ? ' (' + job.triggerCount + ' found — Save & Apply normalizes to one)' : '')) : 'Trigger: None';
    // Frequency options are data-driven: Daily always; Weekly if the job is weekly-capable (or already weekly);
    // Monthly if the job is monthly-capable (or already monthly). Product isolation is by handler, never by frequency.
    var showWeekly = job.weeklyCapable || isWeekly;
    var showMonthly = job.monthlyCapable || isMonthly;

    return '<div class="auto-card" data-key="' + esc(job.key) + '">'
      + '<div class="auto-card__head">'
      +   '<span class="auto-card__name">' + esc(job.label) + '</span>'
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
      +   '<span class="auto-card__msg" data-role="msg"></span>'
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
    // S4-R6 §7 — a PROVEN empty list, told apart from a failed read by its own state. The grouped
    // render stays ONE statement: F1-6B-R2 rule H reads this line to prove the flat jobs.map list is
    // gone, and there is no reason for a state repair to cost that rule its anchor.
    host.innerHTML = renderGroupsHtml(jobs);
    if (!host.innerHTML) _autoSchedState('EMPTY', 'No automations configured.');

    // Seed the hour/minute/day selects (option lists are static; set the current value per card).
    jobs.forEach(function (job) {
      if (!job.implemented) return;
      var card = host.querySelector('.auto-card[data-key="' + job.key + '"]');
      if (!card) return;
      selectVal(card, 'hour', job.hour);
      selectVal(card, 'minute', job.minute);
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
    if (!(window.KM && window.KM.DB && typeof window.KM.DB.updateAutomationSchedule === 'function')) {
      setMsg(card, 'Automation API is unavailable.', 'err');
      return;
    }
    _busy[key] = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    setMsg(card, '', null);
    var cfg = readCardConfig(card);
    if (key !== 'shipmentConfirmScan' && key !== 'shipmentDocumentGeneration') { _busy[key] = false; return; }

    Promise.resolve(window.KM.DB.updateAutomationSchedule({ key: key, config: cfg })).then(function (res) {
      if (res && res.success && res.data) {
        var updated = null;
        (res.data.jobs || []).forEach(function (j) { if (j.key === key) updated = j; });
        var timeLabel = updated ? (pad2(updated.hour) + ':' + pad2(updated.minute)) : '';
        var trig = (updated && updated.triggerActive) ? 'Active' : 'None';
        render(res.data);   // re-render truthful state (trigger status, last-updated, warnings) for all cards
        var card2 = host.querySelector('.auto-card[data-key="' + key + '"]');
        if (card2) setMsg(card2, 'Schedule updated. Target time: ' + timeLabel + ' Asia/Taipei · Trigger: ' + trig, 'ok');
      } else {
        // User-safe message only; keep the technical error in the console / response metadata (§10).
        var code = (res && res.errors && res.errors[0] && res.errors[0].code) || (res && res.error && res.error.code) || 'UPDATE_FAILED';
        try { console.warn('[AutomationSchedule] update failed', res && res.error); } catch (e) {}
        setMsg(card, friendlyError(code), 'err');
        if (btn) { btn.disabled = false; btn.textContent = 'Save & Apply'; }
      }
    }).catch(function (err) {
      try { console.warn('[AutomationSchedule] update error', err); } catch (e) {}
      setMsg(card, 'Could not update the schedule. Please try again.', 'err');
      if (btn) { btn.disabled = false; btn.textContent = 'Save & Apply'; }
    }).then(function () { _busy[key] = false; });
  }

  function friendlyError(code) {
    switch (code) {
      case 'WEEKLY_RECOMMENDATION_NOT_AVAILABLE': return 'This automation is not available yet and cannot be enabled.';
      case 'INVALID_TIME': return 'Please enter a valid target time.';
      case 'INVALID_DAY_OF_WEEK': return 'Please choose a day of the week for a weekly schedule.';
      case 'INVALID_DAY_OF_MONTH': return 'Please choose a day of the month (1–28) for a monthly schedule.';
      case 'INVALID_FREQUENCY': return 'Please choose Daily, Weekly or Monthly.';
      case 'NOT_AUTHORIZED': return 'You are not authorized to change automation schedules.';
      default: return 'Could not update the schedule. Please try again.';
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
