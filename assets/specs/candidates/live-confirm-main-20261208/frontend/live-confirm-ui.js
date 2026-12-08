// Appended to the existing Shipment page. Reuses its Save, allocation and route-refusal flow.
var SH_LIVE_PENDING_ = Object.create(null);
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
            _shLoadAndRender(); _shNote_(sid, 'Shipment confirmed. Documents are ready or not required.'); return;
        }
        if (job.queue_state === 'FAILED') {
            _shNote_(sid, 'Background Confirm needs review: ' + (job.last_error && job.last_error.code || job.state) + '. Job: ' + job.job_id);
            // Acknowledgement clears only browser recovery state. Server attempt/revision guards remain authoritative.
            if (confirm('Background Confirm stopped: ' + job.state + '. Review the shipment and documents before another Confirm. Acknowledge this result?')) _shLiveClear_(sid);
            return;
        }
        _shNote_(sid, 'Confirm ' + (job.queue_state || job.state) + (job.queue_position ? ' (' + job.queue_position + ')' : '') + '. Other pages remain available. Press Confirm Shipment to check status.');
        return;
    }
    if (r && r.success && r.found === false && Date.now() - record.sent_at >= 7 * 60000) {
        _shLiveClear_(sid); _shNote_(sid, 'No queued request was found after the execution window. Review the saved shipment before confirming again.'); return;
    }
    _shNote_(sid, 'Confirm outcome is not yet verified. Nothing was resent. Other pages remain available; press Confirm Shipment to check again.');
}
function _shLiveResume_(sid) {
    var p;
    try { p = _shLiveGet_(sid); } catch (e) { _shNote_(sid, e.message); return true; }
    if (!p) return false;
    Promise.resolve(window.KM.DB.getShipmentConfirmJob({ request_id: p.request_id })).then(function (r) {
        _shLiveMessage_(sid, p, r);
    }, function () { _shLiveMessage_(sid, p, null); });
    return true;
}
function _shLiveAccepted_(sid, result) {
    _shCloseConfirmModal();
    _shNote_(sid, result.can_leave === false ? 'Confirm queued; worker scheduling needs review. No dispatch was repeated. Other pages remain available.' :
        'Confirm queued. Other pages remain available. Press Confirm Shipment to check status.');
}
