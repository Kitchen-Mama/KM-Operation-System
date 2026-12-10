// Appended to the existing Shipment page. Reuses its Save, allocation and route-refusal flow.
var SH_LIVE_PENDING_ = Object.create(null);
var SH_LIVE_PROGRESS_ = Object.create(null), SH_LIVE_CHECKS_ = Object.create(null), SH_LIVE_TIMERS_ = Object.create(null);
async function _shLiveDispatch_(sid, payload) {
    // Decide BEFORE the first accept. A failed capability read is not evidence of an old backend.
    var db = window.KM.DB, answer;
    try {
        if (_shLiveGet_(sid)) return { success: false, zero_write: false, code: 'CONFIRM_RECOVERY_REQUIRED' };
    } catch (e) { return { success: false, zero_write: true, code: 'CONFIRM_STORAGE_UNAVAILABLE', error: e.message }; }
    try { answer = await db.getClientCapabilities(); }
    catch (e) { return { success: false, zero_write: true, code: 'CONFIRM_CAPABILITY_UNPROVEN', error: 'Could not verify Confirm capability. Nothing was sent.' }; }
    if (!answer || !answer.success || !answer.data) return { success: false, zero_write: true, code: 'CONFIRM_CAPABILITY_UNPROVEN', error: 'Could not verify Confirm capability. Nothing was sent.' };
    var cap = answer.data.shipmentConfirmAsync;
    if (!cap || cap.available === false) return db.confirmShipmentAndDispatch(payload);
    var guard = window.KM_PRODUCTION_GUARD_;
    if (cap.available !== true || cap.contract !== 'SHIP-CONFIRM-ASYNC-V1' ||
        !guard || !guard.isActionAllowed('shipment.confirm.accept')) {
        return { success: false, zero_write: true, code: 'CONFIRM_CAPABILITY_MISMATCH', error: 'Background Confirm versions disagree. Nothing was sent.' };
    }
    return _shLiveSend_(sid, payload);
}
function _shLiveKey_(sid) { return 'KM_LIVE_CONFIRM_V1:' + window.KM.DB.envId() + ':' + sid; }
function _shLiveGet_(sid) {
    var k = _shLiveKey_(sid);
    try { return SH_LIVE_PENDING_[k] || JSON.parse(localStorage.getItem(k) || 'null'); }
    catch (e) { throw new Error('Confirm recovery storage is unreadable. Nothing was sent.'); }
}
function _shLivePut_(sid, value) {
    var k = _shLiveKey_(sid);
    // Durability is required BEFORE acceptance is sent. No storage means no background request.
    localStorage.setItem(k, JSON.stringify(value));
    if (localStorage.getItem(k) !== JSON.stringify(value)) throw new Error('Confirm recovery storage could not be verified. Nothing was sent.');
    SH_LIVE_PENDING_[k] = value;
}
function _shLiveClear_(sid) {
    var k = _shLiveKey_(sid); localStorage.removeItem(k); delete SH_LIVE_PENDING_[k];
    if (SH_LIVE_TIMERS_[sid] && typeof clearTimeout === 'function') clearTimeout(SH_LIVE_TIMERS_[sid]);
    delete SH_LIVE_TIMERS_[sid];
    _shDispatchHold14_(sid, false);
}
function _shLiveSend_(sid, payload) {
    var saved, request;
    try {
    saved = _shLiveGet_(sid);
    if (saved) return Promise.resolve({ success: false, code: 'CONFIRM_RECOVERY_REQUIRED', accepted: false, zero_write: false });
    request = Object.assign({}, payload, { contract_version: 'SHIP-CONFIRM-ASYNC-V1',
        request_id: 'LIVE-' + Date.now().toString(36) + '-' + window.crypto.randomUUID() });
    _shLivePut_(sid, { request_id: request.request_id, sent_at: Date.now(), job_id: '', revision: payload.expected_updated_at || '' });
    } catch (e) { return Promise.resolve({ success: false, accepted: false, zero_write: true, code: 'CONFIRM_STORAGE_UNAVAILABLE', error: e.message }); }
    return window.KM.DB.acceptShipmentConfirm(request).then(function (r) {
        if (r && r.accepted && r.job) {
            try { _shLivePut_(sid, { request_id: request.request_id, sent_at: Date.now(), job_id: r.job.job_id, revision: payload.expected_updated_at || '' }); }
            catch (e) { /* The pre-send request id is already durable; status recovery uses that same id. */ }
        } else if (r && r.zero_write === true) _shLiveClear_(sid);
        return r;
    }, function () { return { success: false, stage: 'network', code: 'CONFIRM_OUTCOME_UNKNOWN' }; });
}
function _shLiveMessage_(sid, record, r) {
    var job = r && r.job;
    if (r && r.success && r.found && job) {
        if (job.queue_state === 'DONE') {
            _shLiveClear_(sid); delete _shConfirmSaved_[sid];
            _shLiveShowProgress_(sid, job, 'Shipment confirmed. Documents are ready or not required.');
            Promise.resolve().then(function () { return _shReadbackOne_(sid); }).catch(function () {
                _shLiveShowProgress_(sid, job, 'Shipment completed. The list could not refresh; check status again.');
            }).then(function () { var view = SH_LIVE_PROGRESS_[sid]; if (view) _shLiveShowProgress_(sid, view.job, view.text); }); return;
        }
        if (job.queue_state === 'FAILED') {
            if (SH_LIVE_TIMERS_[sid] && typeof clearTimeout === 'function') clearTimeout(SH_LIVE_TIMERS_[sid]);
            delete SH_LIVE_TIMERS_[sid];
            _shLiveShowProgress_(sid, job, 'Needs review: ' + (job.last_error && (job.last_error.message || job.last_error.code) || job.state));
            return;
        }
        _shLiveShowProgress_(sid, job, _shLiveStageText_(job));
        _shLiveSchedule_(sid, record);
        return;
    }
    if (r && r.success && r.found === false && Date.now() - record.sent_at >= 7 * 60000) {
        _shLiveClear_(sid); _shNote_(sid, 'No queued request was found after the execution window. Review the saved shipment before confirming again.'); return;
    }
    _shLiveShowProgress_(sid, job, 'Status could not be verified. Nothing was resent.');
    _shLiveSchedule_(sid, record);
}
function _shLiveResume_(sid) {
    var p;
    try { p = _shLiveGet_(sid); } catch (e) { _shNote_(sid, e.message); return true; }
    if (!p) return false;
    _shLiveCheck_(sid, p);
    return true;
}
function _shLiveAccepted_(sid, result) {
    _shCloseConfirmModal();
    _shLiveShowProgress_(sid, result.job, result.can_leave === false ? 'Queued; worker scheduling needs review. No dispatch was repeated.' : 'Queued for background confirmation.');
    var record; try { record = _shLiveGet_(sid); } catch (e) {}
    if (record) _shLiveSchedule_(sid, record);
}
function _shLiveStageText_(job) {
    if (job.dispatch_outcome || job.stage === 'DOCUMENTS') {
        var docs = job.documents || [], ready = docs.filter(function (d) { return d.status === 'READY' || d.status === 'GENERATED'; }).length;
        return 'Shipment confirmed. Preparing documents' + (docs.length ? ' (' + ready + '/' + docs.length + ' ready)' : '') + '.';
    }
    if (job.queue_state === 'QUEUED') return 'Queued' + (job.queue_position ? ' (position ' + job.queue_position + ')' : '') + '. Waiting for the worker.';
    return 'Confirming shipment. Stage: ' + (job.stage || 'DISPATCH') + '.';
}
function _shLiveShowProgress_(sid, job, text) {
    SH_LIVE_PROGRESS_[sid] = { job: job || null, text: text };
    if (typeof document === 'undefined') { _shNote_(sid, text); return; }
    var active = document.querySelector('#shipment-draft-section.active, #shippinghistory-section.active');
    var box = null, panel = null;
    if (active) Array.prototype.forEach.call(active.querySelectorAll('[id]'), function (el) {
        if (el.id === 'sh-exec-' + sid) box = el;
        if (el.id === 'sh-live-progress-' + sid) panel = el;
    });
    if (!box) { if (panel && panel.parentNode) panel.parentNode.removeChild(panel); return; }
    if (panel && panel.parentNode !== box) box.insertBefore(panel, box.firstChild);
    if (!panel) {
        var host = box;
        if (!host) { _shNote_(sid, text); return; }
        panel = document.createElement('div'); panel.id = 'sh-live-progress-' + sid; panel.className = 'sh-live-progress';
        panel.style.cssText = 'padding:10px 0;margin-bottom:10px;border-bottom:1px solid #CBD5E1;font-size:12px;overflow-wrap:anywhere;';
        host.insertBefore(panel, host.firstChild);
    }
    var p = job || {}, elapsed = '';
    if (p.accepted_at) elapsed = 'Accepted: ' + p.accepted_at + (p.updated_at ? ' | Updated: ' + p.updated_at : '');
    var buttonStyle = 'min-height:32px;margin:4px 8px 0 0;padding:6px 10px;border:1px solid #CBD5E1;border-radius:4px;background:#fff;color:#334155;font-size:12px;';
    panel.innerHTML = '<div role="status" aria-live="polite"><strong>' + _shEsc(text) + '</strong></div>' +
        '<div style="color:#64748B;margin:4px 0;">' + _shEsc(elapsed) + (p.job_id ? '<br>Job: ' + _shEsc(p.job_id) : '') + '</div>' +
        '<button type="button" class="sh-live-check" style="' + buttonStyle + '" onclick="_shLiveCheck_(\'' + _shEsc(sid) + '\')">Check Status</button>' +
        (p.dispatch_outcome || p.queue_state === 'DONE' ? '<button type="button" style="' + buttonStyle + '" onclick="shViewShipmentDocuments(\'' + _shEsc(sid) + '\')">View Documents</button>' : '') +
        (p.queue_state === 'FAILED' ? '<button type="button" style="' + buttonStyle + '" onclick="_shLiveAcknowledge_(\'' + _shEsc(sid) + '\')">Acknowledge Result</button>' : '');
    var btn = panel.querySelector('.sh-live-check'); if (btn) { btn.disabled = !!SH_LIVE_CHECKS_[sid]; btn.textContent = SH_LIVE_CHECKS_[sid] ? 'Checking...' : 'Check Status'; }
}
function _shLiveCheck_(sid, record) {
    if (SH_LIVE_CHECKS_[sid]) return SH_LIVE_CHECKS_[sid];
    try { record = record || _shLiveGet_(sid); } catch (e) { _shNote_(sid, e.message); return Promise.resolve(null); }
    var db = window.KM && window.KM.DB;
    if (!db || typeof db.getShipmentConfirmJob !== 'function') { _shNote_(sid, 'Status API is unavailable. Nothing was sent.'); return Promise.resolve(null); }
    record = record || { sent_at: Date.now() };
    var pending = Promise.resolve().then(function () { return db.getShipmentConfirmJob(record.request_id ? { request_id: record.request_id } : { shipment_id: sid }); })
        .then(function (r) { _shLiveMessage_(sid, record, r); return r; }, function () { _shLiveMessage_(sid, record, null); return null; });
    SH_LIVE_CHECKS_[sid] = pending;
    var view = SH_LIVE_PROGRESS_[sid]; if (view) _shLiveShowProgress_(sid, view.job, view.text);
    function release() { delete SH_LIVE_CHECKS_[sid]; var v = SH_LIVE_PROGRESS_[sid]; if (v) _shLiveShowProgress_(sid, v.job, v.text); }
    return pending.then(function (r) { release(); return r; }, function () { release(); return null; });
}
function _shLiveSchedule_(sid, record) {
    if (typeof document === 'undefined' || typeof setTimeout !== 'function' || SH_LIVE_TIMERS_[sid]) return;
    if (Date.now() - Number(record.sent_at || Date.now()) > 30 * 60000) return;
    SH_LIVE_TIMERS_[sid] = setTimeout(function () {
        delete SH_LIVE_TIMERS_[sid];
        if (document.hidden) { _shLiveSchedule_(sid, record); return; }
        _shLiveCheck_(sid, record);
    }, 15000);
}
function _shLiveRestoreVisible_() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.history-card[id^="sh-card-"]').forEach(function (card) {
        var sid = card.id.slice(8), view = SH_LIVE_PROGRESS_[sid];
        if (view) _shLiveShowProgress_(sid, view.job, view.text);
        try { var record = _shLiveGet_(sid); if (record) { if (!view) _shLiveShowProgress_(sid, null, 'Checking saved Confirm request...'); _shLiveSchedule_(sid, record); } } catch (e) {}
    });
}
function _shLiveAcknowledge_(sid) {
    var v = SH_LIVE_PROGRESS_[sid];
    if (v && v.job && v.job.queue_state === 'FAILED') { _shLiveClear_(sid); _shNote_(sid, 'Result acknowledged. Review the shipment before any new Confirm.'); }
}
