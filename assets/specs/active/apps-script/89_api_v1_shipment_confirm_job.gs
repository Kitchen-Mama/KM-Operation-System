// Production queue derived from R7; MAIN preflight adapters; original MAIN renderer unchanged.
function csdPrelockGates_(ss, shipmentId) {
function out(o) { return { ok: false, out: o }; }
try {
  var scShip = sc13One_(sc13Read_(ss, 'shipments', []).rows, 'shipment_id', shipmentId);
  sc13AssertReady_(scShip);
  if (sc13LinkIds_(ss, shipmentId).length) sc13Verify_(ss, scShip);
} catch (scError) { return out({ success: false, stage: 'consolidation', zero_write: true, error: String(scError.message || scError) }); }
var docGate;
try { docGate = dgsShipmentReadiness_(ss, shipmentId, {}); }
catch (eg) { docGate = { ok: false, status: 'BLOCKED', reason: 'DOCUMENT_READINESS_CHECK_FAILED', blockers: [{ reason: 'DOCUMENT_READINESS_CHECK_FAILED', message: (eg && eg.message ? String(eg.message) : String(eg)) }] }; }
if (!docGate.ok) {
return out({
success: false, stage: 'document_readiness', shipment_id: shipmentId,
error: 'Cannot Confirm — required shipment documents are not ready.',
document_readiness: docGate, blockers: docGate.blockers,
note: 'The shipment remains ready_to_ship and shipped_at is blank. Nothing was written and no Drive folder or file was created.', zero_write: true
});
}
// R69+EXTID-CAND3 (local candidate): a FORESEEABLE leaf collision refuses the Confirm here - before the lock and before any write.
var leafPeek;
try { leafPeek = docGate.status==='NOT_REQUIRED' ? dgsNoShipmentDocuments_(shipmentId) : dgsShipmentLeafPeek_(ss, shipmentId); }
catch (ep) { leafPeek = { ok: false, reason: 'SHIPMENT_FOLDER_CHECK_FAILED', message: String(ep && ep.message || ep) }; }
if (!leafPeek.ok) return out({ success: false, stage: 'document_folder', code: leafPeek.reason, shipment_id: shipmentId, document_folder: leafPeek,
error: 'Cannot Confirm - the document folder this shipment would use is not provably its own.',
note: 'The shipment remains ready_to_ship and shipped_at is blank. Nothing was written and no Drive folder or file was created.', zero_write: true });
return { ok: true, docGate: docGate, leafPeek: leafPeek };
}
function csdMissingConfirmFields_(sc, body, ss) {
var missing = [];
if (!sc('external_shipment_id')) missing.push('Shipment ID (external)');
if (!sc('reference_id')) missing.push('Reference ID');
if (!sc('warehouse_code') && !(ss && typeof csdResolvedWarehouseCode_ === 'function' && csdResolvedWarehouseCode_(ss, sc))) missing.push('Warehouse Code');
if (!sc('carrier_id') && !csdCarrierToBeAssigned3_(sc)) missing.push('Carrier');   // AD3 A (Owner 8): a blank carrier passes ONLY with the saved explicit to-be-assigned marker; the route stage then allows manual logistics only
if (!sc('shipping_method')) missing.push('Shipping Method');
if (!sc('etd')) missing.push('ETD');
if (!sc('eta') && String(body.route_mode == null ? '' : body.route_mode).trim().toUpperCase() !== 'MANUAL') missing.push('ETA');   // AD3 A (Owner supplement 3): a missing ETA never blocks the explicit manual logistics flow (ETA stays blank = undetermined; nothing is invented)
if (csdNum_(sc('shipment_total_qty')) <= 0 && csdNum_(sc('total_qty')) <= 0) missing.push('Total Qty');
return missing;
}
function csdAllocationReadiness_(ss, shipmentId, sc, srcWarehouseId, srcDomain) {
var csdOvs_ = (srcDomain === 'OVERSEAS' && CSD_OVERSEAS_NO_PO_LINEAGE_) ? csdOverseasTransferEligibility_(ss, { company: sc('company'), country: sc('country'), marketplace: sc('marketplace'), source_warehouse_id: srcWarehouseId, destination_warehouse_id: sc('destination_warehouse_id'), warehouse_id: sc('warehouse_id'), shipment_id: shipmentId }) : null;   // A-delta1 C6
var slaPlan = (csdOvs_ && csdOvs_.eligible === true) ? { ok: true, cols: {}, allocFlips: [], poReconcile: [], already_executed: false, overseas_no_po_lineage: true } : slaPrepareExecution_(ss, shipmentId);   // A-delta1 C5
return { ovs: csdOvs_, plan: slaPlan };
}
function csdConfirmRoutePreflight_(ss, sc, body) {
var overrideTemplateId = scjStr_(body.route_template_id);
var routeMode3_ = String(body.route_mode == null ? '' : body.route_mode).trim().toUpperCase();
if (routeMode3_ && routeMode3_ !== 'MANUAL' && routeMode3_ !== 'TEMPLATE') {  return ({ success: false, code: 'ROUTE_MODE_INVALID', error: 'Cannot Confirm - route_mode must be blank or MANUAL (got ' + routeMode3_ + '). Nothing was written.', stage: 'route_template', zero_write: true }); }
if (routeMode3_ === 'MANUAL' && overrideTemplateId) {  return ({ success: false, code: 'ROUTE_MODE_CONFLICT', error: 'Cannot Confirm - choose either a route template or manual logistics, not both. Nothing was written.', stage: 'route_template', zero_write: true }); }
var tplRes = csdResolveTemplate_(ss, sc, overrideTemplateId), templateId = '', tplNodes = [], manual3_ = null;
if (tplRes.ok) { templateId = tplRes.templateId; tplNodes = csdTemplateNodes_(ss, templateId);
  if (tplNodes.length < 2) tplRes = { ok: false, code: 'ROUTE_TEMPLATE_NODES_INSUFFICIENT', error: 'Route Template "' + templateId + '" needs at least a start and end node (found ' + tplNodes.length + ').' };
  else { var dtc3_ = csdDomesticTerminalCheck3_(ss, sc, csdBindDestinationPlaceholder_(ss, sc, tplNodes).nodes);   // AD3 A: a domestic snapshot must end at the saved destination
    if (!dtc3_.ok) tplRes = { ok: false, code: 'ROUTE_TEMPLATE_TERMINAL_NOT_DESTINATION', error: 'ROUTE_TEMPLATE_TERMINAL_NOT_DESTINATION: route template ' + templateId + ' does not end at this domestic shipment\'s saved destination (' + dtc3_.why + ') - it is not applicable.' }; } }
if (tplRes.ok && routeMode3_ === 'MANUAL') {  return ({ success: false, code: 'ROUTE_MANUAL_NOT_ALLOWED_TEMPLATE_APPLIES', route_template_id: templateId, error: 'Cannot Confirm with manual logistics - route template ' + templateId + ' applies to this shipment; manual logistics is only the fallback when no route applies. Nothing was written.', stage: 'route_template', zero_write: true }); }
if (!tplRes.ok) {
  var elig3_ = CSD_MANUAL_ELIGIBLE_[tplRes.code] === 1, mp3_ = elig3_ ? csdManualRouteNodes3_(ss, sc) : null;
  if (routeMode3_ !== 'MANUAL' || !elig3_ || !mp3_.ok) { 
    var avail3_ = !!(elig3_ && mp3_ && mp3_.ok);
    return ({ success: false, code: (avail3_ && routeMode3_ !== 'MANUAL') ? 'ROUTE_TEMPLATE_NOT_FOUND_MANUAL_AVAILABLE' : ((routeMode3_ === 'MANUAL' && mp3_ && !mp3_.ok) ? mp3_.code : (tplRes.code || 'ROUTE_TEMPLATE_UNRESOLVED')),
      error: tplRes.error + (avail3_ ? ' No route template applies: manual logistics (no route) can be chosen explicitly for this shipment.' : ''), stage: 'route_template', zero_write: true,
      manual_fallback: { available: avail3_, route_mode: 'MANUAL', resolver_code: tplRes.code || '', resolver_error: tplRes.error, reason: avail3_ ? '' : (elig3_ ? mp3_.code : 'ROUTE_MANUAL_NOT_ALLOWED_FOR_' + (tplRes.code || 'UNRESOLVED')), missing_field: (mp3_ && !mp3_.ok) ? mp3_.missing_field : '' } }); }
  manual3_ = mp3_; templateId = manual3_.templateId; tplNodes = manual3_.nodes;
}
return null;
}
function csdConfirmLines_(lineSheet, shipmentId) {
var ls = shipmentReadSheet_(lineSheet);
var lShip = ls.col('shipment_id'), lSku = ls.col('sku');
var lQtyCol = ls.col('shipment_qty'); if (lQtyCol === -1) lQtyCol = ls.col('qty');
var lines = [];
for (var li = 1; li < ls.rows.length; li++) {
if (String(ls.rows[li][lShip]).trim() !== shipmentId) continue;
if (typeof sc13RowRemoved_ === 'function' && sc13RowRemoved_(ls, ls.rows[li])) continue;   // XCO-R15G O-1   // XCO-R15G H2: a removed line never ships
var sku = String(ls.rows[li][lSku] || '').trim();
var qty = Math.round(csdNum_(ls.rows[li][lQtyCol]));
lines.push({ sku: sku, qty: qty });
}
if (!lines.length) return { error: 'Shipment has no lines.' };
for (var lx = 0; lx < lines.length; lx++) { if (!lines[lx].sku || lines[lx].qty <= 0) return { error: 'Every shipment line must have a SKU and shipped quantity > 0.' }; }
return { lines: lines };
}
var SCJ_SCAN_SKIP_PROP_ = "SHIP_CONFIRM_SCAN_LAST_SKIP_V1";
var SCJ_SCAN_BUSY_FOLLOWUPS_ = 10;
var SCJ_LOCKBUSY_PROP_ = "SCJ_LOCKBUSY_V1";
var SCJ_BUILD_VERSION_ = 'LIVE-CONFIRM-MAIN-20261208-V1';
var SCJ_CONTRACT_ = 'SHIP-CONFIRM-ASYNC-V1';
var SCJ_SHEET_ = 'shipment_confirm_jobs';
var SCJ_HEADERS_ = ['job_id', 'request_key', 'request_id', 'environment_id', 'shipment_id', 'accepted_revision', 'input_fingerprint',
  'route_mode', 'route_template_id', 'source', 'state', 'stage', 'attempts', 'generation', 'lease_owner', 'lease_until_ms', 'next_eligible_ms', 'wait_count',
  'dispatch_outcome', 'documents_json', 'last_error_code', 'last_error_stage', 'last_error_at', 'last_error_message', 'run_key',
  'accepted_by', 'accepted_at', 'updated_at', 'completed_at', 'contract_version'];
var SCJ_WORKER_HANDLER_ = 'continueShipmentConfirmJobs';
var SCJ_MAX_ATTEMPTS_ = 2;
var SCJ_LEASE_MS_ = 660000;            // > 6-min execution limit and > the 39_ 10-min document attempt lease
var SCJ_WORKER_BUDGET_MS_ = 240000;    // stop STARTING work after 4 min; checkpoint and hand off
var SCJ_RECOVERY_DELAY_MS_ = 120000;   // the one automatic recovery waits this long
var SCJ_CONTINUE_DELAY_MS_ = 1000;
var SCJ_LOCK_MS_ = 10000;
var SCJ_ACTIVE_ = { ACCEPTED: 1, RUNNING: 1, DOCUMENTS_PENDING: 1, RETRY_PENDING: 1 };
var SCJ_TZ_ = 'Asia/Taipei';
var SCJ_BUSY_WAIT_MS_ = 60000;          // review R3: a live document-class lease of another run is waited for, not counted as a failure
var SCJ_MAX_WAITS_ = 15;                // ... at most 15 waits (15 min > the 10-min class lease) per job, then it is a normal failure
var SCJ_DISPATCH_START_LIMIT_MS_ = 60000;   // review R4: at most ONE 22_ dispatch per execution, started in its first minute
var SCJ_BACKOFF_MS_ = 300000;           // review R2: a stopped run never re-arms faster than this
var SCJ_LOCK_BACKOFF_MS_ = 60000;      // re-review N1: a worker that cannot get the script lock (a 22_ dispatch holds it) re-arms after 1 min
// Re-review N2: the request fingerprint covers a FIXED list of Confirm-relevant columns (absent = ''), never 'every column', so a schema
// release that adds a column, or a writer touching an unrelated cell, cannot mint a new request key for an unchanged revision.
var SCJ_FP_SHIP_COLS_ = ['shipment_id', 'status', 'record_origin', 'company', 'country', 'marketplace', 'source_warehouse_id', 'destination_warehouse_id', 'warehouse_id',
  'warehouse_code', 'external_shipment_id', 'reference_id', 'carrier_id', 'shipping_method', 'last_mile_delivery', 'rate_card_id', 'rate_card_version', 'etd', 'eta',
  'ship_from', 'shipment_total_qty', 'total_qty', 'shipment_total_cartons'];
var SCJ_FP_LINE_COLS_ = ['shipment_line_id', 'shipment_id', 'sku', 'shipment_qty', 'qty', 'line_status', 'note', 'shipment_carton_qty', 'units_per_carton', 'carton_no_start', 'carton_no_end'];
var SCJ_FAILED_STATES_ = { NEEDS_MANUAL: 1, RECONCILIATION_REQUIRED: 1, REJECTED_STALE: 1 };
var SCJ_COMMIT_TRIES_ = 4;
var SCJ_WAKE_PROP_ = 'SCJ_WORKER_WAKE_V1';          // re-review N4: { id, due_ms } of the one pending worker wake-up (a fired one-off can stay listed)
var SCJ_WAKE_STALE_MARGIN_MS_ = 120000;
var SCJ_SCAN_LOCK_RETRIES_ = 2;
var SCJ_SCAN_RETRY_CODES_ = { CONFIRM_JOB_LOCK_UNAVAILABLE: 1, CONFIRM_JOB_OUTCOME_UNKNOWN: 1 };   // F-QUEUE: retried with the SAME request id (bounded, in-run), then RETRY_LATER for the same-day resume; never a terminal skip. The lock code is kept: a lock-free acceptance no longer answers it, but it is still a retryable contract code
function scjNowMs_() { return Date.now(); }
function scjStr_(v) { return String(v == null ? '' : v).trim(); }
function scjInt_(v) { var n = Number(v); return isFinite(n) ? Math.floor(n) : 0; }
function scjHas_(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }   // T review nit: own keys only (never 'constructor' etc.)
function scjIso_(ms) { try { return Utilities.formatDate(new Date(ms), SCJ_TZ_, 'yyyy-MM-dd HH:mm:ss'); } catch (e) { return String(ms); } }
function scjSha_(text) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8), s = '';
  for (var i = 0; i < b.length; i++) { var x = b[i] < 0 ? b[i] + 256 : b[i]; s += (x < 16 ? '0' : '') + x.toString(16); }
  return s;
}
function scjUnwrap_(x) { if (x && typeof x.getContent === 'function') { try { return JSON.parse(x.getContent()); } catch (e) { return { success: false, code: 'RESPONSE_UNREADABLE' }; } } return x || {}; }
// Review R1: the identity of the DATABASE only (stable across releases). Never the release profile id: a release must not reset a request
// key and with it the attempt cap of an unchanged revision. No raw id is stored, only a fingerprint.
function scjEnvironmentId_() {
  try { var id = SpreadsheetApp.getActiveSpreadsheet().getId(); return id ? 'KMDB:' + scjSha_(id).slice(0, 16) : ''; } catch (e) { return ''; }
}
// Re-review N1: ONE lock type for the ledger in every context - the script lock (always available, web app and trigger alike). It is the same
// lock 22_ holds during a dispatch, so ONLY THE WORKER takes it (claim, checkpoints, wake-up replace/clear; it backs off and logs when busy).
// F-QUEUE (Owner 2026-12-05): acceptance takes NO lock - Apps Script has no named lock, the document lock is excluded (N1) and the user lock
// depends on the effective user - so a dispatch or a document step in progress can never turn "queued" into "busy".
function scjLock_() { try { return LockService.getScriptLock(); } catch (e) { return null; } }
function scjLocked_(fn) {
  var lock = scjLock_(), held = false;
  if (!lock) return { ok: false, code: 'CONFIRM_JOB_LOCK_UNAVAILABLE' };
  try { held = lock.tryLock(SCJ_LOCK_MS_); if (!held) return { ok: false, code: 'CONFIRM_JOB_LOCK_UNAVAILABLE' }; return { ok: true, value: fn() }; }
  finally { if (held) try { lock.releaseLock(); } catch (e) {} }
}

// ---- ledger ------------------------------------------------------------------------------------------------------
function scjLedger_(ss) {
  var sh = ss && ss.getSheetByName(SCJ_SHEET_); if (!sh) return null;
  var lastCol = sh.getLastColumn(); if (lastCol < 1) return null;   // header row only: capability / acceptance never read the whole ledger for this
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return scjStr_(h); });
  if (SCJ_HEADERS_.some(function (h) { return head.indexOf(h) < 0; })) return null;
  return { sheet: sh, head: head };
}
function scjCapability_() {
  var led = null; try { led = scjLedger_(SpreadsheetApp.getActiveSpreadsheet()); } catch (e) {}
  var gate = lcmGate_(); return { contract: SCJ_CONTRACT_, build: SCJ_BUILD_VERSION_, available: !!led && !gate, reason: gate || (led ? '' : 'CONFIRM_JOB_LEDGER_UNAVAILABLE') };
}
function scjRows_(led) {
  var v = led.sheet.getDataRange().getValues(), head = (v[0] || []).map(function (h) { return scjStr_(h); }), out = [];
  for (var r = 1; r < v.length; r++) { var o = { __row: r + 1 }; head.forEach(function (h, i) { if (h) o[h] = v[r][i]; }); if (scjStr_(o.job_id)) out.push(o); }
  return out;
}
function scjFind_(led, jobId) { var hit = scjRows_(led).filter(function (o) { return scjStr_(o.job_id) === jobId; }); return hit.length === 1 ? hit[0] : null; }
function scjPatch_(led, rowNo, patch) {
  var cols = Object.keys(patch).map(function(k){return led.head.indexOf(k);}).filter(function(c){return c>=0;}).sort(function(a,b){return a-b;});
  if (!cols.length) return;
  // Every ledger patch is protected by the existing script lock; append-only acceptance never edits this row.
  var first=cols[0],range=led.sheet.getRange(rowNo,first+1,1,cols[cols.length-1]-first+1),values=range.getValues()[0];
  cols.forEach(function(c){values[c-first]=patch[led.head[c]];});range.setValues([values]);
}
function scjDocs_(o) { try { var d = JSON.parse(scjStr_(o.documents_json) || '[]'); return Array.isArray(d) ? d : []; } catch (e) { return []; } }
function scjUiState_(o) {
  var s = scjStr_(o.state);
  if (s === 'COMPLETED') return 'COMPLETED';
  if (s === 'NEEDS_MANUAL' || s === 'RECONCILIATION_REQUIRED' || s === 'REJECTED_STALE' || s === 'NOT_STARTED' || s === 'SUPERSEDED') return 'FAILED_REVIEW';
  return scjStr_(o.dispatch_outcome) ? 'SHIPPED_DOCUMENTS_PENDING' : 'ACCEPTED';
}
// F-QUEUE: QUEUED = accepted, waiting for its turn to dispatch; RUNNING = dispatching or rendering documents; DONE; FAILED (needs review).
// Queued acceptance is not concurrent execution: the worker starts at most one new 22_ dispatch per execution.
function scjWaiting_(o) { var s = scjStr_(o.state); return (s === 'ACCEPTED' || s === 'RETRY_PENDING') && !scjStr_(o.dispatch_outcome); }
function scjQueueState_(o) {
  var s = scjStr_(o.state);
  if (s === 'COMPLETED') return 'DONE';
  if (scjWaiting_(o)) return 'QUEUED';
  if (SCJ_ACTIVE_[s]) return 'RUNNING';
  return 'FAILED';
}
// Review nit 5: a waiting row behind an EARLIER active row, or an earlier row of the same intent, of the same shipment (a racing twin the
// worker will supersede or hold) is not a separate place in the queue. A new job after a FAILED earlier one still counts.
function scjShadowed_(rows, x) { return rows.some(function (p) { return p.__row < x.__row && scjStr_(p.shipment_id) === scjStr_(x.shipment_id) && scjStr_(p.environment_id) === scjStr_(x.environment_id) && scjCounts_(p) && (SCJ_ACTIVE_[scjStr_(p.state)] || scjStr_(p.request_key) === scjStr_(x.request_key)); }); }
function scjJobDto_(o, rows) {
  if (!o) return null;
  var qs = scjQueueState_(o), pos = null;
  if (qs === 'QUEUED' && rows) { pos = 1; rows.forEach(function (x) { if (scjQueueOrder_(x, o) < 0 && scjWaiting_(x) && scjStr_(x.environment_id) === scjStr_(o.environment_id) && !scjShadowed_(rows, x)) pos++; }); }
  return { job_id: scjStr_(o.job_id), shipment_id: scjStr_(o.shipment_id), accepted_revision: scjStr_(o.accepted_revision), source: scjStr_(o.source),
    contract_version: scjStr_(o.contract_version), state: scjStr_(o.state), ui_state: scjUiState_(o), queue_state: qs, queue_position: pos, stage: scjStr_(o.stage),
    dispatch_outcome: scjStr_(o.dispatch_outcome), attempts: scjInt_(o.attempts), max_attempts: SCJ_MAX_ATTEMPTS_, documents: scjDocs_(o),
    last_error: scjStr_(o.last_error_code) ? { code: scjStr_(o.last_error_code), stage: scjStr_(o.last_error_stage), at: scjStr_(o.last_error_at), message: scjStr_(o.last_error_message) } : null,
    accepted_at: scjStr_(o.accepted_at), updated_at: scjStr_(o.updated_at), completed_at: scjStr_(o.completed_at) };
}
function scjActiveDocumentJob_(ss, sid) {
  var led=scjLedger_(ss),env=scjEnvironmentId_();
  return led && env ? scjRows_(led).filter(function(j){return scjStr_(j.shipment_id)===sid && scjStr_(j.environment_id)===env && SCJ_ACTIVE_[scjStr_(j.state)];})[0] || null : null;
}
function scjQueueDocuments_(ss, sid, actor) {
  var gate=lcmGate_(),env=scjEnvironmentId_(),led=scjLedger_(ss);
  if(gate || !env || !led)return {success:false,code:gate || 'DOCUMENT_QUEUE_UNAVAILABLE',zero_write:true};
  if(typeof rtrProductionTargetCheck_==='function'){var target=rtrProductionTargetCheck_();if(target)return {success:false,code:target.code,zero_write:true};}
  var result=scjLocked_(function(){
    var ship=scjShipment_(ss,sid);
    if(!ship.ok || !csdIsDispatchedStatus_(ship.sc('status').toLowerCase()))return {code:'SHIPMENT_NOT_DISPATCHED'};
    var active=scjActiveDocumentJob_(ss,sid);if(active)return {job:active,existing:true};
    var now=scjNowMs_(),stamp=scjIso_(now),id='DOCS-'+Utilities.getUuid().replace(/-/g,'').slice(0,16);
    var fresh={job_id:'SCJ-'+Utilities.getUuid().replace(/-/g,'').slice(0,12).toUpperCase(),request_key:scjSha_(env+'|'+sid+'|'+id),request_id:id,
      environment_id:env,shipment_id:sid,accepted_revision:editTok_(ship.raw('updated_at')),input_fingerprint:'DOCUMENTS_ONLY',source:'MANUAL',
      state:'DOCUMENTS_PENDING',stage:'DOCUMENTS',attempts:0,generation:0,next_eligible_ms:now,wait_count:0,dispatch_outcome:'ALREADY_DISPATCHED',
      documents_json:'[]',accepted_by:actor,accepted_at:stamp,updated_at:stamp,contract_version:SCJ_CONTRACT_};
    // Prove a wake before writing; a lost append must not be presented as an accepted request.
    var wake=scjEnsureWakeNoLock_();if(!wake.ok)return {code:'WORKER_UNSCHEDULABLE'};
    try{led.sheet.appendRow(led.head.map(function(h){return fresh[h]===undefined?'':fresh[h];}));SpreadsheetApp.flush();}
    catch(e){var back=scjByRequest_(scjRows_(led),id);if(!back)return {code:'DOCUMENT_QUEUE_OUTCOME_UNKNOWN',unknown:true};return {job:back};}
    var back=scjByRequest_(scjRows_(led),id);return back?{job:back}:{code:'DOCUMENT_QUEUE_OUTCOME_UNKNOWN',unknown:true};
  });
  if(!result.ok)return {success:false,code:result.code,zero_write:null};
  var value=result.value;
  if(!value.job)return {success:false,code:value.code,zero_write:value.unknown?null:true,outcome_unknown:!!value.unknown};
  var wake=scjEnsureWakeNoLock_();
  return {success:true,accepted:true,retried:true,existing:!!value.existing,request_id:scjStr_(value.job.request_id),
    job:scjJobDto_(value.job,scjRows_(led)),warning:wake.ok?null:{code:'WORKER_WAKE_UNPROVEN'}};
}
function scjNewest_(rows) { return rows.slice().sort(function (a, b) { return scjStr_(b.accepted_at) < scjStr_(a.accepted_at) ? -1 : scjStr_(b.accepted_at) > scjStr_(a.accepted_at) ? 1 : b.__row - a.__row; })[0] || null; }
// F-QUEUE: a racing lock-free acceptance can leave a later twin row; the worker marks it SUPERSEDED (last_error_message = the winner's job id).
// Every lookup answers with the job that runs, never with the superseded twin.
function scjCounts_(o) { var s = scjStr_(o.state); return s !== 'NOT_STARTED' && s !== 'SUPERSEDED'; }
function scjResolve_(rows, o) {
  for (var i = 0; o && scjStr_(o.state) === 'SUPERSEDED' && i < 5; i++) {
    var w = scjStr_(o.last_error_message), n = rows.filter(function (x) { return scjStr_(x.job_id) === w; })[0];
    if (!n) break; o = n;
  }
  return o || null;
}
function scjByRequest_(rows, rid) {
  var mine = rows.filter(function (o) { return scjStr_(o.request_id) === rid; });
  return scjResolve_(rows, mine.filter(scjCounts_)[0] || mine[0] || null);
}

// ---- shipment identity -------------------------------------------------------------------------------------------
function scjShipment_(ss, sid) {
  var sh = ss.getSheetByName('shipments'); if (!sh) return { ok: false, code: 'SHIPMENTS_SHEET_MISSING' };
  var t = shipmentReadSheet_(sh), ic = t.col('shipment_id'), hits = [];
  for (var r = 1; ic >= 0 && r < t.rows.length; r++) if (scjStr_(t.rows[r][ic]) === sid) hits.push(t.rows[r]);
  if (hits.length !== 1) return { ok: false, code: hits.length ? 'SHIPMENT_NOT_UNIQUE' : 'SHIPMENT_NOT_FOUND' };
  var rv = hits[0];
  return { ok: true, t: t, rv: rv, sc: function (n) { var c = t.col(n); return c === -1 ? '' : scjStr_(rv[c]); }, raw: function (n) { var c = t.col(n); return c === -1 ? undefined : rv[c]; } };
}
// Immutable input fingerprint: the whole saved shipment row and its saved line rows, plus the Confirm options. Never browser state.
function scjFingerprint_(ss, sid, ship, routeMode, templateId) {
  var row = {}, lines = [];
  SCJ_FP_SHIP_COLS_.forEach(function (k) { var c = ship.t.col(k); row[k] = c === -1 ? '' : editTok_(ship.rv[c]); });
  var ls = ss.getSheetByName('shipment_lines');
  if (ls) { var lt = shipmentReadSheet_(ls), c = lt.col('shipment_id'); for (var r = 1; c >= 0 && r < lt.rows.length; r++) if (scjStr_(lt.rows[r][c]) === sid) { var o = {}; SCJ_FP_LINE_COLS_.forEach(function (k) { var x = lt.col(k); o[k] = x === -1 ? '' : editTok_(lt.rows[r][x]); }); lines.push(o); } }
  lines.sort(function (a, b) { return scjStr_(a.shipment_line_id) < scjStr_(b.shipment_line_id) ? -1 : 1; });
  return scjSha_(JSON.stringify([row, lines, scjStr_(routeMode).toUpperCase(), scjStr_(templateId)]));
}

// ---- triggers (one pending continuation at most; create first, then remove the others) ------------------------------
// T proposal (W/T owner, folded in by F-QUEUE): snapshot the worker triggers that exist BEFORE create() and delete only those. Two interleaved
// calls then do not delete each other's new trigger; in the interleaving tested (queue Q10) 1 or 2 remain (the wake property names one and
// the worker re-plans). A failed create() or a platform error is outside that claim.
// addOnly (the lock-free acceptance path): create one and delete nothing.
function scjReplaceWorkerTrigger_(delayMs, addOnly) {
  var made, old = [];
  if (!addOnly) try { old = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === SCJ_WORKER_HANDLER_; }); } catch (e) {}
  try { made = ScriptApp.newTrigger(SCJ_WORKER_HANDLER_).timeBased().after(Math.max(SCJ_CONTINUE_DELAY_MS_, Math.round(delayMs))).create(); }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  var id = made && typeof made.getUniqueId === 'function' ? made.getUniqueId() : null;
  try { PropertiesService.getScriptProperties().setProperty(SCJ_WAKE_PROP_, JSON.stringify({ id: id, due_ms: scjNowMs_() + Math.max(SCJ_CONTINUE_DELAY_MS_, Math.round(delayMs)) })); } catch (e) {}
  old.forEach(function (t) { try { if (!id || t.getUniqueId() !== id) ScriptApp.deleteTrigger(t); } catch (e) {} });
  return { ok: true };
}
// A wake-up is pending only if the recorded one is still listed and not past its due time + margin (a fired one-off may remain listed).
function scjWakePending_(withinMs) {
  var w = null; try { w = scjJson_(PropertiesService.getScriptProperties().getProperty(SCJ_WAKE_PROP_)); } catch (e) {}
  if (!w || scjNowMs_() > scjInt_(w.due_ms) + SCJ_WAKE_STALE_MARGIN_MS_) return false;
  if (typeof withinMs === 'number' && scjInt_(w.due_ms) > scjNowMs_() + Math.max(SCJ_CONTINUE_DELAY_MS_, Math.round(withinMs))) return false;
  try { return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === SCJ_WORKER_HANDLER_ && (!w.id || t.getUniqueId() === w.id); }); } catch (e) { return false; }
}
function scjEnsureWorkerTrigger_(ms) {
  return scjLocked_(function () { return scjWakePending_(ms) ? true : scjReplaceWorkerTrigger_(ms).ok; });
}
// F-QUEUE: the acceptance-side ensure, WITHOUT the lock. It only ADDS a wake-up when none is pending and never deletes one; the worker
// (under the lock) collapses extra wake-ups when it replaces its own, and re-reads the ledger after clearing its last one.
function scjAddWorkerTrigger_(delayMs) { return scjReplaceWorkerTrigger_(delayMs, true); }
function scjEnsureWakeNoLock_() { return scjWakePending_(SCJ_CONTINUE_DELAY_MS_) ? { ok: true } : scjAddWorkerTrigger_(SCJ_CONTINUE_DELAY_MS_); }
function scjLog_(code, detail) { try { console.error('SCJ_WORKER ' + code + (detail ? ' ' + detail : '')); } catch (e) {} }
function scjClearWorkerTriggers_() { try { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === SCJ_WORKER_HANDLER_) ScriptApp.deleteTrigger(t); }); } catch (e) {} try { PropertiesService.getScriptProperties().deleteProperty(SCJ_WAKE_PROP_); } catch (e) {} }

// ---- acceptance --------------------------------------------------------------------------------------------------
function scjRefuse_(code, error, extra) { return jsonResponse_(Object.assign({ success: false, accepted: false, code: code, error: error, zero_write: true, business_writes: 0 }, extra || {})); }
function handleShipmentConfirmAccept_(body, internal) {   // internal = { source: 'SCHEDULER', run_key } from the 89_ scan only; doPost passes the body alone
  body = body || {};
  var liveGate = lcmGate_(); if (liveGate) return scjRefuse_(liveGate, 'Background Confirm is not installed or enabled. Nothing was written.');
  if (scjStr_(body.contract_version) !== SCJ_CONTRACT_) return scjRefuse_('ASYNC_CONTRACT_MISMATCH', 'This page and the server disagree on the background Confirm contract. Nothing was written; use the normal Confirm.', { server_contract: SCJ_CONTRACT_ });
  var sid = scjStr_(body.shipment_id), rid = scjStr_(body.request_id), actor = scjStr_(body.actor) || 'operation-system', source = (internal && internal.source === 'SCHEDULER') ? 'SCHEDULER' : 'MANUAL';   // final review: never from a request body
  var routeMode = scjStr_(body.route_mode).toUpperCase(), tplId = scjStr_(body.route_template_id);
  if (!sid) return scjRefuse_('SHIPMENT_ID_REQUIRED', 'shipment_id is required. Nothing was written.');
  if (!/^[A-Za-z0-9._:-]{6,80}$/.test(rid)) return scjRefuse_('REQUEST_ID_REQUIRED', 'A request id (6-80 characters) is required. Nothing was written.');
  if (routeMode && routeMode !== 'MANUAL' && routeMode !== 'TEMPLATE') return scjRefuse_('ROUTE_MODE_INVALID', 'route_mode must be blank, TEMPLATE or MANUAL. Nothing was written.');
  var envId = scjEnvironmentId_(); if (!envId) return scjRefuse_('ENVIRONMENT_UNPROVEN', 'The server could not prove which database it serves. Nothing was written.');
  var ss = SpreadsheetApp.getActiveSpreadsheet(), led = scjLedger_(ss);
  if (!led) return scjRefuse_('CONFIRM_JOB_LEDGER_UNAVAILABLE', 'Background Confirm is not installed on this backend. Nothing was written; use the normal Confirm and keep the page open.');
  var mine = scjByRequest_(scjRows_(led), rid);   // a lost reply / a reload: the same request reads back its job (never a second one)
  if (mine) {
    if (scjStr_(mine.shipment_id) !== sid) return scjRefuse_('REQUEST_ID_CONFLICT', 'This request id already belongs to another shipment. Nothing was written.');
    if (scjCounts_(mine)) return scjAcceptedReply_(led, mine, true);
  }
  var ship = scjShipment_(ss, sid); if (!ship.ok) return scjRefuse_(ship.code, 'Cannot Confirm: ' + ship.code + '. Nothing was written.');
  var status = ship.sc('status').toLowerCase(), jobsOfShip = scjRows_(led).filter(function (o) { return scjStr_(o.shipment_id) === sid; });
  if (status === 'cancelled') return scjRefuse_('SHIPMENT_CANCELLED', 'Cannot Confirm: this Shipment Draft was cancelled. Nothing was written.');
  if (ship.sc('record_origin') === 'IMPORT_HISTORICAL') return scjRefuse_('SHIPMENT_HISTORICAL_RECORD', 'Cannot Confirm: an imported historical record is never dispatched here. Nothing was written.');
  if (csdIsDispatchedStatus_(status)) return scjRefuse_('SHIPMENT_ALREADY_DISPATCHED', 'This shipment is already Shipped. Nothing was written; its documents are retried from the Documents panel, never by Confirm.', { job: scjJobDto_(scjNewest_(jobsOfShip)) });
  if (status !== 'ready_to_ship') return scjRefuse_('SHIPMENT_NOT_READY_TO_SHIP', 'Cannot Confirm: the shipment reads "' + status + '", not Ready to Ship. Nothing was written.');
  var gate = editP1Gate15f2_(ship.raw('updated_at'), body.expected_updated_at);
  if (gate) return scjRefuse_(gate.code, gate.error, { data: gate.data });
  if (editTokSame_(ship.raw('updated_at'), body.expected_updated_at) !== 'SAME') return scjRefuse_('EDIT_CONFLICT', 'EDIT_CONFLICT: this shipment was changed after your Save (another tab or user). Nothing was accepted. Reload, review, then Confirm again.', { data: { current_updated_at: editTok_(ship.raw('updated_at')) } });
  var lsh = ss.getSheetByName('shipment_lines'), lc = lsh ? csdConfirmLines_(lsh, sid) : { error: 'shipment_lines sheet not found' };   // review #10: the same line rule as 22_
  if (lc.error) return scjRefuse_('CONFIRM_PREFLIGHT_BLOCKED', 'Cannot Confirm - ' + lc.error + ' Nothing was written.', { stage: 'validate' });
  var pg = csdPrelockGates_(ss, sid); if (!pg.ok) return scjRefuse_('CONFIRM_PREFLIGHT_BLOCKED', pg.out.error || 'Cannot Confirm.', { preflight: pg.out, blockers: pg.out.blockers || [] });
  var missing = csdMissingConfirmFields_(ship.sc, { route_mode: routeMode }, ss);
  if (missing.length) return scjRefuse_('CONFIRM_PREFLIGHT_BLOCKED', 'Cannot Confirm — missing required fields: ' + missing.join(', '), { missing: missing });
  var dest = csdDestTypeGate22_(ss, ship.sc) || csdLogicalPlatformGate22_(ship.sc);   // the same read-only destination rules 22_ applies in its lock
  if (dest) return scjRefuse_('CONFIRM_PREFLIGHT_BLOCKED', dest.error, { preflight: dest, blockers: [{ code: dest.code }] });
  var routeCheck = csdConfirmRoutePreflight_(ss, ship.sc, { route_mode: routeMode, route_template_id: tplId });
  if (routeCheck) return jsonResponse_(Object.assign({ accepted: false, business_writes: 0 }, routeCheck));
  // PO allocations must already be prepared (the page runs the canonical allocation writer before accept; the scan never runs a writer).
  var src = ship.sc('source_warehouse_id'); if (!src) return scjRefuse_('SHIPMENT_SOURCE_WAREHOUSE_MISSING', 'Cannot Confirm - this Shipment declares no source warehouse. Nothing was written.', { stage: 'source' });
  var alloc; try { alloc = csdAllocationReadiness_(ss, sid, ship.sc, src, (typeof shipmentSourceDomain_ === 'function') ? shipmentSourceDomain_(ss, src) : 'FACTORY'); }
  catch (eA) { return scjRefuse_('PO_ALLOCATION_CHECK_FAILED', 'Cannot Confirm - the PO allocation check failed: ' + String(eA && eA.message || eA) + '. Nothing was written.', { stage: 'po_allocation' }); }
  if (!alloc.plan.ok) { var ac = scjStr_(alloc.plan.error); return scjRefuse_(/^[A-Z][A-Z0-9_]+$/.test(ac) ? ac : 'PO_ALLOCATION_NOT_READY', 'Cannot Confirm - PO allocations are not ready (' + ac + '). Prepare them on the Shipment page; nothing was written and no writer was run.', { stage: 'po_allocation', detail: alloc.plan.detail || null, overseas_transfer_check: alloc.ovs }); }
  var revision = editTok_(ship.raw('updated_at')), fp = scjFingerprint_(ss, sid, ship, routeMode, tplId);
  var key = scjSha_(JSON.stringify([envId, sid, revision, fp]));
  var now = scjNowMs_(), stamp = scjIso_(now);
  // F-QUEUE (Owner 2026-12-05): no lock from here on. (1) re-read the ledger: the same intent answers with its job, a failed unchanged version
  // or another active job of this shipment is refused; (2) make sure a worker wake-up exists BEFORE writing - none possible = refuse, zero write;
  // (3) append ONE row; (4) prove it by read-back - unproven = OUTCOME_UNKNOWN, never "accepted"; (5) re-check the wake-up. Two acceptances racing
  // past (1) are arbitrated by the worker under the lock (scjArbitrate_): the earliest row runs, a later twin is SUPERSEDED and never dispatched.
  var rows = scjRows_(led);
  var live = rows.filter(function (o) { return scjStr_(o.request_key) === key && scjCounts_(o); })[0];
  if (live) return scjAcceptedReply_(led, live, true);
  var last = scjNewest_(rows.filter(function (o) { return scjStr_(o.shipment_id) === sid && scjStr_(o.environment_id) === envId && scjCounts_(o); }));
  if (scjFailedUnchanged_(last, ship.raw('updated_at'), source, routeMode, tplId)) return scjRefuse_('SHIPMENT_CONFIRM_FAILED_UNCHANGED', 'The last background Confirm of this shipment version with the same Confirm options failed and needs review. Nothing new was accepted. Review the failed job; a corrected shipment or different Confirm options (for example manual logistics) can be confirmed.', { job: scjJobDto_(last) });
  var other = rows.filter(function (o) { return scjStr_(o.shipment_id) === sid && SCJ_ACTIVE_[scjStr_(o.state)] && scjStr_(o.environment_id) === envId; })[0];   // review R2: a foreign-environment row never blocks
  if (other) return scjRefuse_('SHIPMENT_CONFIRM_JOB_ACTIVE', 'Another background Confirm for this shipment is still running. Nothing new was accepted.', { job: scjJobDto_(other, rows) });
  var wake = scjEnsureWakeNoLock_();
  if (!wake.ok) return scjRefuse_('WORKER_UNSCHEDULABLE', 'The server could not schedule its background worker (' + scjStr_(wake.error).slice(0, 200) + '). Nothing was written or dispatched; use the normal Confirm and keep the page open.');
  var jobId = 'SCJ-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
  var fresh = { job_id: jobId, request_key: key, request_id: rid, environment_id: envId, shipment_id: sid, accepted_revision: scjStr_(body.expected_updated_at), input_fingerprint: fp,   /* byte-identical to the sent token (proved SAME above); the key uses the canonical revision */
    route_mode: routeMode, route_template_id: tplId, source: source, state: 'ACCEPTED', stage: 'DISPATCH', attempts: 0, generation: 0, lease_owner: '',
    lease_until_ms: '', next_eligible_ms: now, wait_count: 0, dispatch_outcome: '', documents_json: '[]', last_error_code: '', last_error_stage: '', last_error_at: '',
    last_error_message: '', run_key: source === 'SCHEDULER' ? scjStr_(internal.run_key) : '', accepted_by: actor, accepted_at: stamp, updated_at: stamp, completed_at: '', contract_version: SCJ_CONTRACT_ };
  var appendError = '';
  try { led.sheet.appendRow(led.head.map(function (h) { return fresh[h] === undefined ? '' : fresh[h]; })); } catch (eW) { appendError = String(eW && eW.message || eW); }
  try { SpreadsheetApp.flush(); } catch (e) {}
  var back = null; try { back = scjFind_(led, jobId); } catch (eR) { appendError = appendError || String(eR && eR.message || eR); }   // an append that landed before its error is read back
  if (!back || scjStr_(back.request_key) !== key) return scjRefuse_('CONFIRM_JOB_OUTCOME_UNKNOWN', 'The server could not prove this request was queued' + (appendError ? ' (' + appendError.slice(0, 200) + ')' : '') + '. It is NOT shown as queued, but it may still be queued; check status with the same request id before confirming again.', { retryable: true, zero_write: null, ledger_write: 'UNKNOWN', request_id: rid });
  var woke = scjWakePending_() ? { ok: true } : scjAddWorkerTrigger_(SCJ_CONTINUE_DELAY_MS_);   // the worker may have cleared its last wake-up meanwhile
  var all = scjRows_(led), first = all.filter(function (o) { return o.__row < back.__row && scjStr_(o.request_key) === key && scjCounts_(o); })[0];   // a racing twin landed first: answer with it
  return scjAcceptedReply_(led, first || back, !!first, woke.ok ? '' : 'WORKER_WAKE_UNPROVEN', all);
}
// Re-review N2 + F: same revision AND same Confirm options; an automatic flow (scan) never counts other options as a new intent (12.4 F).
function scjFailedUnchanged_(last, curRevision, source, routeMode, tplId) {
  return !!(last && SCJ_FAILED_STATES_[scjStr_(last.state)] && editTokSame_(curRevision, scjStr_(last.accepted_revision)) === 'SAME'
    && (source === 'SCHEDULER' || (scjStr_(last.route_mode).toUpperCase() === routeMode && scjStr_(last.route_template_id) === tplId)));
}
// accepted:true only for a row that was read back. can_leave only while a wake-up is proven (review #8 / re-review N4: a reload re-arms only
// when no wake-up is pending, and adds - never replaces - one).
function scjAcceptedReply_(led, row, existing, warn, rows) {
  var active = !!SCJ_ACTIVE_[scjStr_(row.state)];
  if (active && !warn && existing) { var w = scjEnsureWakeNoLock_(); if (!w.ok) warn = 'WORKER_WAKE_UNPROVEN'; }
  var out = { success: true, accepted: true, existing: !!existing, can_leave: active && !warn, business_writes: 0, job: scjJobDto_(row, rows || scjRows_(led)) };
  if (warn) out.warning = { code: warn, message: 'The request is queued, but the server could not prove its background worker is scheduled. Keep this page open or check again later; nothing was dispatched twice.' };
  return jsonResponse_(out);
}

// ---- status (read only) ------------------------------------------------------------------------------------------
function handleShipmentConfirmJobStatus_(body) {
  body = body || {};
  var ss = SpreadsheetApp.getActiveSpreadsheet(), led = scjLedger_(ss);
  if (!led) return jsonResponse_({ success: false, code: 'CONFIRM_JOB_LEDGER_UNAVAILABLE', read_only: true, found: false, job: null });
  var rows = scjRows_(led), jid = scjStr_(body.job_id), rid = scjStr_(body.request_id), sid = scjStr_(body.shipment_id), hit = null;
  if (jid) hit = scjResolve_(rows, rows.filter(function (o) { return scjStr_(o.job_id) === jid; })[0] || null);
  else if (rid) hit = scjByRequest_(rows, rid);
  else if (sid) { var ofShip = rows.filter(function (o) { return scjStr_(o.shipment_id) === sid; }); hit = scjNewest_(ofShip.filter(function (o) { return scjStr_(o.state) !== 'SUPERSEDED'; })) || scjNewest_(ofShip); }
  else return jsonResponse_({ success: false, code: 'JOB_QUERY_REQUIRED', read_only: true, found: false, job: null });
  return jsonResponse_({ success: true, read_only: true, found: !!hit, job: scjJobDto_(hit, rows) });
}

// ---- worker ------------------------------------------------------------------------------------------------------
function continueShipmentConfirmJobs() { return scjRunWorker_(); }
function scjRunWorker_(options) {
  var gate = lcmGate_(); if (gate) return { stopped_reason: gate, processed: [] };
  var start = scjNowMs_(), result;
  scjAudit_('worker', { phase: 'START', started_at: scjIso_(start) });
  try { result = scjRunWorkerBody_(options); return result; }
  catch (e) { result = { stopped_reason: 'WORKER_EXCEPTION', processed: [], error: String(e && e.message || e).slice(0, 300) }; throw e; }
  finally {
    var p = result && result.processed || [], failures = p.filter(function (x) { return SCJ_FAILED_STATES_[x.outcome] || x.outcome === 'NEEDS_MANUAL'; }).length;
    scjAudit_('worker', { phase: 'END', started_at: scjIso_(start), finished_at: scjIso_(scjNowMs_()), duration_ms: scjNowMs_() - start,
      processed: p.length, pending: result && result.pending, completed: p.filter(function (x) { return x.outcome === 'COMPLETED'; }).length, failed: failures,
      stopped_reason: result && result.stopped_reason || '', error: result && result.error || '',
      scan: scjScanSummary_(result && result.scan), unresolved_documents: result && result.unresolved_documents || null, business_outcome: scjWorkerOutcome_(result) });
  }
}
var SCJ_PROGRESS_PATCH_ = 'LIVE-SHIPMENT-PROGRESS-20261211-V6';
function scjScanSummary_(scan) {
  var r = scan && (scan.run || scan.last_run);
  return r ? { run_key: r.run_key, scanned: r.scanned || 0, accepted: r.accepted || 0, existing: r.existing || 0,
    skipped: r.skipped || 0, failed: r.failed || 0, stopped_reason: r.stopped_reason || '', finished_at: r.finished_at || '',
    retained_previous_run: !!(scan && !scan.run && scan.last_run), blockers: scjScanBlockers_(r) } : null;
}
function scjScanBlockers_(run) {
  var counts = {}, samples = [];
  (run && run.items || []).forEach(function (item) {
    if (item.outcome !== 'FAILED' && item.outcome !== 'RETRY_LATER' && !(item.outcome === 'SKIPPED' && item.code !== 'SHIPMENT_NOT_READY_TO_SHIP')) return;
    var code = scjStr_(item.code) || 'UNSPECIFIED'; counts[code] = (counts[code] || 0) + 1;
    if (samples.length < 8) samples.push({ shipment_id: item.shipment_id, code: code, reason: scjStr_(item.reason || item.message).slice(0, 240) });
  });
  return { counts: counts, samples: samples, items_retained: (run && run.items || []).length, scanned: run && run.scanned || 0 };
}
// Historical failed attempts must not hide a newer recovery, or be counted once per retry.
function scjUnresolvedDocuments_(led, env) {
  var latest = {}, report = { count: 0, counts: {}, samples: [] };
  scjRows_(led).forEach(function (job) {
    if (scjStr_(job.environment_id) !== env || !scjCounts_(job)) return;
    var sid = scjStr_(job.shipment_id); if (!sid) return;
    if (!latest[sid] || job.__row > latest[sid].__row) latest[sid] = job;
  });
  Object.keys(latest).sort().forEach(function (sid) {
    var job = latest[sid];
    if (scjStr_(job.stage) !== 'DOCUMENTS' || !scjStr_(job.dispatch_outcome) || !SCJ_FAILED_STATES_[scjStr_(job.state)]) return;
    var code = scjStr_(job.last_error_code) || scjStr_(job.state);
    report.count++; report.counts[code] = (report.counts[code] || 0) + 1;
    if (report.samples.length < 8) report.samples.push({ shipment_id: sid, job_id: job.job_id, code: code, message: scjStr_(job.last_error_message).slice(0, 240) });
  });
  return report;
}
function scjWorkerOutcome_(result) {
  if (!result) return 'UNVERIFIED';
  if (result.stopped_reason) return 'STOPPED';
  var scan = result.scan, run = scan && scan.run, p = result.processed || [];
  if (scan && scan.success === false) return 'SCAN_FAILED';
  if (run && (!run.finished_at || run.stopped_reason)) return 'SCAN_INCOMPLETE';
  if ((run && run.failed) || p.some(function (x) { return SCJ_FAILED_STATES_[x.outcome] || x.outcome === 'NEEDS_MANUAL'; })) return 'PARTIAL_FAILURE';
  if (result.pending) return 'PENDING';
  if (result.unresolved_documents && result.unresolved_documents.count) return 'DOCUMENT_REVIEW_REQUIRED';
  if (p.some(function (x) { return x.outcome !== 'COMPLETED'; })) return 'UNVERIFIED';
  return p.length ? 'COMPLETED' : run ? 'SCAN_COMPLETE' : 'ZERO_QUEUED';
}
function scjAudit_(kind, summary) {
  var entry = Object.assign({ patch: SCJ_PROGRESS_PATCH_, kind: kind }, summary);
  try { console.log(JSON.stringify(entry)); } catch (e) {}
  if (entry.phase === 'END') try { PropertiesService.getScriptProperties().setProperty('SCJ_LAST_' + kind.toUpperCase() + '_V1', JSON.stringify(entry).slice(0, 8000)); } catch (eP) { scjLog_('SUMMARY_STORE_FAILED', kind); }
}
function scjManualActive_(led) { return scjRows_(led).some(function (o) { return scjStr_(o.source) === 'MANUAL' && SCJ_ACTIVE_[scjStr_(o.state)]; }); }
function scjRunWorkerBody_(options) {
  var gate = lcmGate_(); if (gate) return { stopped_reason: gate, processed: [] };
  var start = scjNowMs_(), deadline = start + SCJ_WORKER_BUDGET_MS_, owner = 'W-' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), out = { run_id: owner, processed: [], stopped_reason: '' };
  var ss = SpreadsheetApp.getActiveSpreadsheet(), led = scjLedger_(ss);
  if (!led) { out.stopped_reason = 'CONFIRM_JOB_LEDGER_UNAVAILABLE'; scjClearWorkerTriggers_(); return out; }
  var wd = scjLocked_(function () { return scjReplaceWorkerTrigger_(SCJ_LEASE_MS_ + 5000); }); if (!wd.ok) scjLog_(wd.code, 'watchdog');   // watchdog (review #8: under the ledger lock): a dead execution resumes after its lease
  var envId = scjEnvironmentId_(), seen = {}, dispatched = 0;
  if (!envId) out.stopped_reason = 'ENVIRONMENT_UNPROVEN';
  if (typeof rtrProductionTargetCheck_ === 'function' && typeof RTR_PRODUCTION_PROFILE_ !== 'undefined') { var g = rtrProductionTargetCheck_(); if (g) { out.stopped_reason = g.code; return out; } }   // environment-level: the whole batch stops
  while (!out.stopped_reason && scjNowMs_() < deadline) {
    var allowDispatch = dispatched === 0 && scjNowMs_() - start <= SCJ_DISPATCH_START_LIMIT_MS_;
    var cl = scjLocked_(function () { return scjClaim_(led, owner, seen, envId, allowDispatch); });
    if (!cl.ok) { out.stopped_reason = cl.code; scjLog_(cl.code, 'claim'); break; }
    if (cl.value.stop) { out.stopped_reason = cl.value.stop; break; }
    if (!cl.value.job) break;
    var c = cl.value; seen[c.job.job_id] = 1; c.dispatchInvoked = false;
    var r;
    try { r = scjProcess_(ss, led, c, deadline); }
    catch (e) { r = scjFinish_(led, c, 'RETRY', scjStr_(c.job.stage) || 'DISPATCH', 'WORKER_EXCEPTION', String(e && e.message || e)); }   // a ledger write failure inside here propagates
    if (c.dispatchInvoked) dispatched++;
    out.processed.push({ job_id: c.job.job_id, shipment_id: c.job.shipment_id, outcome: r });
    if (r === 'LOCK_BUSY') { if (!c.committingFailure) scjLockBusyNote_(scjStr_(c.job.job_id), c.gen);   /* final review: a failure commit (incl. a failed real 22_ call) blocked by the lock still counts on reclaim; only provable progress continues free */ out.stopped_reason = 'CONFIRM_JOB_LOCK_UNAVAILABLE'; break; }
  }
  // A scan can consume the execution budget. Drain accepted work first; never scan over a live manual lease.
  if (!(options && options.allowScan === false) && !out.stopped_reason && !out.processed.length && !scjManualActive_(led) && scjNowMs_() - start < SCJ_DISPATCH_START_LIMIT_MS_ && scjScanDueInMs_() === 0) {
    try { out.scan = scjScan_({ manual: false }); } catch (eS) { out.scan = { success: false, reason: 'SCAN_EXCEPTION' }; out.stopped_reason = 'SCAN_EXCEPTION'; }
  }
  var fin = scjLocked_(function () { var w = scjNextWake_(led); if (w !== null && out.stopped_reason) w = Math.max(w, out.stopped_reason === 'CONFIRM_JOB_LOCK_UNAVAILABLE' ? SCJ_LOCK_BACKOFF_MS_ : SCJ_BACKOFF_MS_);
    if (w === null) { scjClearWorkerTriggers_(); w = scjNextWake_(led); if (w !== null) scjReplaceWorkerTrigger_(w); }   // F-QUEUE: a lock-free acceptance may have seen the wake-up just cleared; re-read after the clear
    else scjReplaceWorkerTrigger_(w); return true; });   // review R2: a stopped run backs off, never spins
  if (!fin.ok) { scjLog_(fin.code, 'wake-up'); scjReplaceWorkerTrigger_(SCJ_LOCK_BACKOFF_MS_, true); }   // re-review N1: without the lock, never silent and never without a wake-up
  if (out.stopped_reason) scjLog_(out.stopped_reason, 'run ' + owner);
  out.pending = scjRows_(led).filter(function (o) { return SCJ_ACTIVE_[scjStr_(o.state)]; }).length;
  out.unresolved_documents = scjUnresolvedDocuments_(led, envId);
  return out;
}
function scjQueueOrder_(a, b) { return (scjStr_(a.source) === 'MANUAL' ? 0 : 1) - (scjStr_(b.source) === 'MANUAL' ? 0 : 1) || scjInt_(a.next_eligible_ms) - scjInt_(b.next_eligible_ms) || a.__row - b.__row; }
function scjNextWake_(led) {
  var now = scjNowMs_(), best = null;
  scjRows_(led).forEach(function (o) {
    var s = scjStr_(o.state), at = null;
    var documentDue = scjStr_(o.dispatch_outcome) ? lcmDocumentDueInMs_(o) : 0;
    if (documentDue === null) return;
    if (s === 'ACCEPTED') at = scjInt_(o.next_eligible_ms);   // F-QUEUE: a held racing twin waits its next_eligible_ms (a fresh row: now)
    else if (s === 'RETRY_PENDING' || s === 'DOCUMENTS_PENDING') at = scjInt_(o.next_eligible_ms);
    else if (s === 'RUNNING') at = scjInt_(o.lease_until_ms) + 1000;
    if (at !== null) at = Math.max(at, now + documentDue);
    if (at !== null) best = best === null ? at : Math.min(best, at);
  });
  var sd = null; try { sd = scjScanDueInMs_(); } catch (e) {}   // review #7: a pending same-day scan keeps a wake-up
  if (sd !== null) { if (sd === 0 && scjManualActive_(led)) sd = SCJ_LOCK_BACKOFF_MS_; best = best === null ? now + sd : Math.min(best, now + sd); }
  return best === null ? null : Math.max(SCJ_CONTINUE_DELAY_MS_, best - now);
}
// F-QUEUE: acceptance writes without the lock, so two acceptances of one shipment can both land. Under the lock, before any claim, a
// never-run ACCEPTED row is compared with the EARLIER rows of its shipment (same environment): an earlier job of the same intent, an earlier
// dispatched job, or an earlier failed job of the same version and options wins and this row becomes SUPERSEDED (no attempt, never
// dispatched); an earlier job still active holds this row back. Acceptance applies the same rules before writing; this closes the race.
function scjArbitrate_(led, rows, envId, now, stamp) {
  var held = {};
  rows.forEach(function (o) {
    if (scjStr_(o.state) !== 'ACCEPTED' || scjInt_(o.generation) !== 0 || scjStr_(o.environment_id) !== envId) return;
    var prior = rows.filter(function (p) { return p.__row < o.__row && scjStr_(p.shipment_id) === scjStr_(o.shipment_id) && scjStr_(p.environment_id) === envId && scjCounts_(p); });
    if (!prior.length) return;
    var win = prior.filter(function (p) { return scjStr_(p.request_key) === scjStr_(o.request_key); })[0] || prior.filter(function (p) { return scjStr_(p.dispatch_outcome); })[0];
    if (!win && !prior.some(function (p) { return SCJ_ACTIVE_[scjStr_(p.state)]; })) { var last = scjNewest_(prior); if (scjFailedUnchanged_(last, scjStr_(o.accepted_revision), scjStr_(o.source), scjStr_(o.route_mode).toUpperCase(), scjStr_(o.route_template_id))) win = last; }
    if (win) {
      scjPatch_(led, o.__row, { state: 'SUPERSEDED', last_error_code: 'SUPERSEDED_BY_EARLIER_JOB', last_error_stage: 'ACCEPT', last_error_at: stamp, last_error_message: scjStr_(win.job_id), updated_at: stamp });
      o.state = 'SUPERSEDED'; o.last_error_message = scjStr_(win.job_id); return;
    }
    if (prior.some(function (p) { return SCJ_ACTIVE_[scjStr_(p.state)]; })) {
      held[scjStr_(o.job_id)] = 1;
      if (scjInt_(o.next_eligible_ms) <= now) { scjPatch_(led, o.__row, { next_eligible_ms: now + SCJ_LOCK_BACKOFF_MS_, updated_at: stamp }); o.next_eligible_ms = now + SCJ_LOCK_BACKOFF_MS_; }
    }
  });
  return held;
}
function scjClaim_(led, owner, seen, envId, allowDispatch) {
  var now = scjNowMs_(), stamp = scjIso_(now), pick = [], rows = scjRows_(led), held = scjArbitrate_(led, rows, envId, now, stamp);
  rows.forEach(function (o) {
    var s = scjStr_(o.state), inc = -1;
    if (!SCJ_ACTIVE_[s] || seen[scjStr_(o.job_id)] || held[scjStr_(o.job_id)]) return;
    if (scjStr_(o.environment_id) !== envId) {   // review R2: closed per row, no attempt, never dispatched here; other jobs continue
      if (s === 'RUNNING' && scjInt_(o.lease_until_ms) > now) return;
      scjPatch_(led, o.__row, { state: 'NEEDS_MANUAL', lease_owner: '', lease_until_ms: '', last_error_code: 'CONFIRM_JOB_ENVIRONMENT_MISMATCH', last_error_stage: scjStr_(o.stage), last_error_at: stamp, last_error_message: 'Accepted in another database environment; not run here.', updated_at: stamp }); return;
    }
    if (allowDispatch === false && !scjStr_(o.dispatch_outcome)) return;   // review R4: one dispatch per execution
    if (scjStr_(o.dispatch_outcome)) { var due = lcmDocumentDueInMs_(o); if (due === null || due > 0) return; }
    if (s === 'ACCEPTED') inc = scjInt_(o.next_eligible_ms) <= now ? 1 : -1;
    else if (s === 'DOCUMENTS_PENDING') inc = scjInt_(o.next_eligible_ms) <= now ? 0 : -1;
    else if (s === 'RETRY_PENDING') inc = scjInt_(o.next_eligible_ms) <= now ? 1 : -1;
    else if (s === 'RUNNING') {
      if (scjInt_(o.lease_until_ms) > now) return;   // live lease of another execution: never stolen
      if (scjLockBusyTake_(scjStr_(o.job_id), scjInt_(o.generation))) inc = 0;   // 12.4 F: it stopped only because the lock was busy - a continuation, not a crash
      else if (scjInt_(o.attempts) >= SCJ_MAX_ATTEMPTS_) { scjPatch_(led, o.__row, { state: 'NEEDS_MANUAL', lease_owner: '', lease_until_ms: '', last_error_code: 'WORKER_LEASE_EXPIRED', last_error_stage: scjStr_(o.stage), last_error_at: stamp, last_error_message: 'The last execution ended without an outcome after the automatic recovery was used.', updated_at: stamp }); return; }
      else inc = 1;
    }
    if (inc >= 0) pick.push({ o: o, inc: inc });
  });
  if (!pick.length) return { job: null };
  pick.sort(function (a, b) { return scjQueueOrder_(a.o, b.o); });
  var p = pick[0], o = p.o;
  if (scjStr_(o.contract_version) !== SCJ_CONTRACT_) { scjPatch_(led, o.__row, { state: 'NEEDS_MANUAL', last_error_code: 'CONTRACT_VERSION_UNSUPPORTED', last_error_stage: scjStr_(o.stage), last_error_at: stamp, updated_at: stamp }); return { job: null, retry: true }; }
  var prevState = scjStr_(o.state), attempts = scjInt_(o.attempts) + p.inc, gen = scjInt_(o.generation) + 1;
  scjPatch_(led, o.__row, { state: 'RUNNING', attempts: attempts, generation: gen, lease_owner: owner, lease_until_ms: now + SCJ_LEASE_MS_, next_eligible_ms: now, updated_at: stamp });
  o.state = 'RUNNING'; o.attempts = attempts; o.generation = gen; o.lease_owner = owner;
  return { job: o, owner: owner, gen: gen, prevState: prevState, inc: p.inc };
}
// Fenced checkpoint: the row must still belong to this execution (owner + generation).
// Review R6: returns 'OK' | 'FENCED' (the row belongs to a newer execution) | 'LOCK_BUSY' (bounded retries exhausted; nothing written).
function scjCommit_(led, c, patch) {
  for (var i = 0; i < SCJ_COMMIT_TRIES_; i++) {
    var r = scjLocked_(function () {
      var o = scjFind_(led, scjStr_(c.job.job_id));
      if (!o || scjStr_(o.lease_owner) !== c.owner || scjInt_(o.generation) !== c.gen) return 'FENCED';
      patch.updated_at = scjIso_(scjNowMs_()); scjPatch_(led, o.__row, patch); return 'OK';
    });
    if (r.ok) return r.value;
    try { Utilities.sleep(500 * (i + 1)); } catch (e) {}
  }
  return 'LOCK_BUSY';
}
function scjC_(led, c, patch, ok) { var r = scjCommit_(led, c, patch); return r === 'OK' ? ok : r; }
function scjFinish_(led, c, kind, stage, code, message, docs) {
  var now = scjNowMs_(), stamp = scjIso_(now), att = scjInt_(c.job.attempts), state;
  if (kind === 'STALE') state = 'REJECTED_STALE';
  else if (kind === 'RECONCILE') state = 'RECONCILIATION_REQUIRED';
  else if (kind === 'RETRY' && att < SCJ_MAX_ATTEMPTS_) state = 'RETRY_PENDING';
  else state = 'NEEDS_MANUAL';
  var patch = { state: state, lease_owner: '', lease_until_ms: '', next_eligible_ms: state === 'RETRY_PENDING' ? now + SCJ_RECOVERY_DELAY_MS_ : now,
    last_error_code: code, last_error_stage: stage, last_error_at: stamp, last_error_message: scjStr_(message).slice(0, 500) };
  if (docs) patch.documents_json = JSON.stringify(docs.slice(0, 20));
  c.committingFailure = true;   // final review: if this failure commit is blocked by the lock, the reclaim must count the attempt
  return scjC_(led, c, patch, state);
}
function scjProcess_(ss, led, c, deadline) {
  var j = c.job, sid = scjStr_(j.shipment_id);
  if (!scjStr_(j.dispatch_outcome)) {
    var d = scjDispatch_(ss, j, c);
    if (d.wait) return scjWait_(led, c, 'DISPATCH', 'CONFIRM_LOCK_WAIT_EXHAUSTED');   // 12.4 F: lock contention is waiting, not a work failure
    if (d.fail) return scjFinish_(led, c, d.fail.kind, 'DISPATCH', d.fail.code, d.fail.message);
    var dk = scjCommit_(led, c, { dispatch_outcome: d.outcome, stage: 'DOCUMENTS' }); if (dk !== 'OK') return dk;
    j.dispatch_outcome = d.outcome;
    if (scjNowMs_() >= deadline) return scjC_(led, c, { state: 'DOCUMENTS_PENDING', lease_owner: '', lease_until_ms: '', next_eligible_ms: scjNowMs_() }, 'DOCUMENTS_PENDING');
  }
  var documentWait = lcmDocumentDueInMs_(j);
  if (documentWait === null || documentWait > 0) return scjC_(led, c, { state: 'DOCUMENTS_PENDING', lease_owner: '', lease_until_ms: '', next_eligible_ms: scjNowMs_() }, 'DOCUMENTS_PENDING');
  if (scjNowMs_() + 120000 >= deadline) return scjWait_(led, c, 'DOCUMENTS', 'DOCUMENT_BUDGET_WAIT_EXHAUSTED');
  var r;
  try { r = dgsGenerateShipmentDocuments_(ss, sid, scjStr_(j.accepted_by) || 'operation-system', { deadline_ms: deadline - 15000, max_new_documents: 1 }) || {}; }
  finally { lcmInvalidateDocuments_(); }
  if (r.status === 'NOT_REQUIRED') return scjC_(led, c, { state: 'COMPLETED', stage: 'DONE', lease_owner: '', lease_until_ms: '', documents_json: '[]', completed_at: scjIso_(scjNowMs_()) }, 'COMPLETED');
  var docs = scjDocsOf_(ss, sid, r), res = r.results || [];
  if (!res.length && !r.ok) return scjFinish_(led, c, (typeof dgsRetryable_ === 'function' && dgsRetryable_(r.reason)) ? 'RETRY' : 'MANUAL', 'DOCUMENTS', scjStr_(r.reason) || 'DOCUMENT_GENERATION_FAILED', scjStr_(r.message), docs);
  function any(st) { return res.filter(function (x) { return x.status === st; })[0]; }
  var hit;
  if ((hit = any('RECONCILIATION_REQUIRED'))) return scjFinish_(led, c, 'RECONCILE', 'DOCUMENTS', 'DOCUMENT_RECONCILIATION_REQUIRED', hit.class_key + ': ' + (hit.orphan_file_ids || []).join(', '), docs);
  if ((hit = any('FAILED') || any('CONFIGURATION_REQUIRED'))) return scjFinish_(led, c, 'MANUAL', 'DOCUMENTS', scjStr_(hit.reason) || hit.status, hit.class_key, docs);
  var WAITR = { DOCUMENT_ATTEMPT_IN_PROGRESS: 1, LOCK_UNAVAILABLE: 1 };   // review R3 + 12.4 F: a live class lease or a busy registry lock is waiting, not a failure
  var busy = res.filter(function (x) { return x.status === 'FAILED_RETRYABLE' && WAITR[x.reason]; }), otherRetry = res.filter(function (x) { return x.status === 'FAILED_RETRYABLE' && !WAITR[x.reason]; });
  if (busy.length && !otherRetry.length) return scjWait_(led, c, 'DOCUMENTS', 'DOCUMENT_WAIT_EXHAUSTED', docs);
  if ((hit = any('FAILED_RETRYABLE'))) return scjFinish_(led, c, 'RETRY', 'DOCUMENTS', scjStr_(hit.reason) || 'DOCUMENT_FAILED_RETRYABLE', hit.class_key, docs);
  if (any('DEFERRED')) {
    // Expensive prerequisite reads must not produce an unlimited, silent zero-progress loop.
    if (!scjInt_(r.generated)) return scjWait_(led, c, 'DOCUMENTS', 'DOCUMENT_BUDGET_WAIT_EXHAUSTED', docs);
    return scjC_(led, c, { state: 'DOCUMENTS_PENDING', lease_owner: '', lease_until_ms: '', next_eligible_ms: scjNowMs_(), documents_json: JSON.stringify(docs.slice(0, 20)) }, 'DOCUMENTS_PENDING');
  }
  return scjC_(led, c, { state: 'COMPLETED', stage: 'DONE', lease_owner: '', lease_until_ms: '', documents_json: JSON.stringify(docs.slice(0, 20)), completed_at: scjIso_(scjNowMs_()) }, 'COMPLETED');
}
// 12.4 F: waiting (lock / lease contention) never consumes an attempt. The increment this claim made is refunded and the job goes back to the
// state it was claimed from (ACCEPTED / RETRY_PENDING), or continues without a new attempt (DOCUMENTS_PENDING, also used for an undispatched
// continuation after a counted crash). Bounded by SCJ_MAX_WAITS_: then NEEDS_MANUAL with the wait code, still without consuming an attempt.
function scjWait_(led, c, stage, exhaustedCode, docs) {
  var j = c.job, waits = scjInt_(j.wait_count), now = scjNowMs_(), refund = (c.inc > 0 && (c.prevState === 'ACCEPTED' || c.prevState === 'RETRY_PENDING')) ? c.inc : 0;
  var patch = { attempts: scjInt_(j.attempts) - refund, lease_owner: '', lease_until_ms: '' };
  if (docs) patch.documents_json = JSON.stringify(docs.slice(0, 20));
  if (waits >= SCJ_MAX_WAITS_) { patch.state = 'NEEDS_MANUAL'; patch.last_error_code = exhaustedCode; patch.last_error_stage = stage; patch.last_error_at = scjIso_(now); patch.last_error_message = 'Waited ' + waits + ' times for ' + (exhaustedCode === 'DOCUMENT_BUDGET_WAIT_EXHAUSTED' ? 'a safe document rendering budget' : 'a busy lock or document lease') + '; no work attempt was used.'; return scjC_(led, c, patch, 'NEEDS_MANUAL'); }
  patch.state = refund ? c.prevState : 'DOCUMENTS_PENDING'; patch.next_eligible_ms = now + SCJ_BUSY_WAIT_MS_; patch.wait_count = waits + 1;
  return scjC_(led, c, patch, stage === 'DISPATCH' ? 'DISPATCH_WAITING' : 'DOCUMENTS_WAITING');
}
function scjLockBusyNotes_() { try { return scjJson_(PropertiesService.getScriptProperties().getProperty(SCJ_LOCKBUSY_PROP_)) || {}; } catch (e) { return {}; } }
function scjLockBusyNote_(jobId, gen) { try { var m = scjLockBusyNotes_(), k = Object.keys(m); if (k.length >= 50) delete m[k[0]]; m[jobId] = gen; PropertiesService.getScriptProperties().setProperty(SCJ_LOCKBUSY_PROP_, JSON.stringify(m)); } catch (e) { scjLog_('LOCKBUSY_NOTE_UNWRITABLE', jobId); } }
function scjLockBusyTake_(jobId, gen) { var m = scjLockBusyNotes_(); if (m[jobId] !== gen) return false; delete m[jobId]; try { var P = PropertiesService.getScriptProperties(); if (Object.keys(m).length) P.setProperty(SCJ_LOCKBUSY_PROP_, JSON.stringify(m)); else P.deleteProperty(SCJ_LOCKBUSY_PROP_); } catch (e) {} return true; }
function scjDocsOf_(ss, sid, r) {
  var reg = []; try { reg = dgsGeneratedFor_(ss, 'shipment', sid) || []; } catch (e) {}
  return (r.results || []).map(function (x) {
    var row = reg.filter(function (g) { return scjStr_(g.document_id) === scjStr_(x.document_id); })[0] || {};
    return { class_key: scjStr_(x.class_key), document_id: scjStr_(x.document_id), status: scjStr_(x.status), reason: scjStr_(x.reason), file_id: scjStr_(row.file_id), pdf_file_id: scjStr_(row.pdf_file_id) };
  });
}
// The dispatch stage: prove from the rows first (never a second dispatch), then revalidate the accepted revision and inputs, then the real Confirm.
function scjDispatch_(ss, j, c) {
  var sid = scjStr_(j.shipment_id), ship = scjShipment_(ss, sid);
  if (!ship.ok) return { fail: { kind: 'MANUAL', code: ship.code } };
  var status = ship.sc('status').toLowerCase();
  if (csdIsDispatchedStatus_(status)) {
    var dc = csdDispatchConsistency_(ss, sid, csdCountRowsFor_(ss, 'shipment_routes', 'shipment_id', sid), csdEventExists_(ss, sid), csdMovementExists_(ss, sid));
    return dc.ok ? { outcome: 'ALREADY_DISPATCHED' } : { fail: { kind: 'RECONCILE', code: 'DISPATCH_STATE_INCONSISTENT', message: (dc.why || []).slice(0, 5).join('; ') } };
  }
  if (status === 'cancelled') return { fail: { kind: 'STALE', code: 'SHIPMENT_CANCELLED', message: 'Cancelled after acceptance; nothing was dispatched.' } };
  if (status !== 'ready_to_ship') return { fail: { kind: 'STALE', code: 'SHIPMENT_NOT_READY_TO_SHIP', message: 'Status is ' + status + '.' } };
  if (editTokSame_(ship.raw('updated_at'), scjStr_(j.accepted_revision)) !== 'SAME') return { fail: { kind: 'STALE', code: 'EDIT_CONFLICT', message: 'Changed after acceptance (' + editTok_(ship.raw('updated_at')) + ').' } };
  if (scjFingerprint_(ss, sid, ship, j.route_mode, j.route_template_id) !== scjStr_(j.input_fingerprint)) return { fail: { kind: 'STALE', code: 'CONFIRM_INPUT_CHANGED', message: 'Shipment or line values differ from the accepted ones.' } };
  var mark = null, out;
  try { mark = kmSrcRevMark_('confirmShipmentAndDispatch', { shipment_id: sid }); } catch (eM) { return { fail: { kind: 'RETRY', code: 'SOURCE_REVISION_UNAVAILABLE', message: String(eM && eM.message || eM) } }; }
  if (c) c.dispatchInvoked = true;   // review R4: only a real 22_ call counts
  try { out = scjUnwrap_(handleConfirmShipmentAndDispatch_({ shipment_id: sid, expected_updated_at: scjStr_(j.accepted_revision), route_mode: scjStr_(j.route_mode), route_template_id: scjStr_(j.route_template_id), actor: scjStr_(j.accepted_by) || 'operation-system' }, { defer_documents: true })); }
  catch (eC) { out = { success: false, thrown: true, error: String(eC && eC.message || eC) }; }
  finally { if (mark) kmSrcRevBump_(mark); }
  if (out.success) return { outcome: out.already_confirmed ? 'ALREADY_DISPATCHED' : 'DISPATCHED' };
  var code = scjStr_(out.code);
  if (code === 'CONFIRM_ROLLBACK_UNVERIFIED' || code === 'DISPATCH_STATE_INCONSISTENT') return { fail: { kind: 'RECONCILE', code: code, message: scjStr_(out.error) } };
  if (out.thrown) return { fail: { kind: 'RETRY', code: 'DISPATCH_OUTCOME_UNKNOWN', message: out.error } };
  if (out.dispatch_outcome === 'ROLLED_BACK_VERIFIED') return { fail: { kind: 'RETRY', code: 'CONFIRM_ROLLED_BACK', message: scjStr_(out.error) } };
  if (code === 'LOCK_UNAVAILABLE' && out.zero_write === true) return { wait: true };   // 12.4 F: another dispatch held the lock; nothing was written
  if (code === 'EDIT_CONFLICT' || code === 'SHIPMENT_CANCELLED') return { fail: { kind: 'STALE', code: code, message: scjStr_(out.error) } };
  return { fail: { kind: 'MANUAL', code: code || ('CONFIRM_REFUSED_' + scjStr_(out.stage).toUpperCase()), message: scjStr_(out.error) } };
}

// ---- P2: daily scan (Administration > Automation Schedule `shipmentConfirmScan`, default OFF, 18:00 Asia/Taipei) -------------
// The scan only ENQUEUES through handleShipmentConfirmAccept_ (the same gates, the same request key, the same worker). It reads only
// SAVED rows (expected_updated_at = the stored revision), never browser state, never sends anything and never enables another job.
// 18:00 is a target: the 45_ daily trigger (or any later tick) runs it once the Taipei clock has passed the configured time; one run per
// Taipei day (run key = yyyy-MM-dd), shared with Run Now; a crashed run may be resumed after SCJ_SCAN_STALE_MS_ by a later tick.
var SCJ_SCAN_JOB_KEY_ = 'shipmentConfirmScan';
var SCJ_SCAN_HANDLER_ = 'runDailyShipmentConfirmScan';
var SCJ_SCAN_PROP_ = 'SHIP_CONFIRM_SCAN_LAST_RUN_V1';
var SCJ_SCAN_STALE_MS_ = 900000;
var SCJ_SCAN_MAX_ITEMS_ = 50;
var SCJ_SCAN_STOP_CODES_ = { CONFIRM_JOB_LEDGER_UNAVAILABLE: 1, ENVIRONMENT_UNPROVEN: 1, ASYNC_CONTRACT_MISMATCH: 1, RATE_QUOTE_RULES_UNAVAILABLE: 1, CARRIER_RULES_UNAVAILABLE: 1 };   // T: a half-synced deployment stops the batch
function scjScanConfig_() {
  try { var jobs = lcmGate_() ? null : lcmReadConfig_(); return jobs && jobs[SCJ_SCAN_JOB_KEY_] || null; } catch (e) { return null; }
}
function scjJson_(s) { try { var o = JSON.parse(s || ''); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
function scjHm_(h, m) { return ('0' + scjInt_(h)).slice(-2) + ':' + ('0' + scjInt_(m)).slice(-2); }
function scjScheduledPrepareGuard_(ss, ship, internal) {
  var gate = lcmGate_(), cfg = scjScanConfig_();
  if (gate) return gate;
  if (!cfg || cfg.enabled !== true) return 'DISABLED';
  if (!scjEnvironmentId_() || ss.getId() !== internal.database_id) return 'ENVIRONMENT_UNPROVEN';
  if (typeof rtrProductionTargetCheck_ === 'function') { var target = rtrProductionTargetCheck_(); if (target) return target.code; }
  if (scjStr_(ship.status).toLowerCase() !== 'ready_to_ship' || scjStr_(ship.record_origin) === 'IMPORT_HISTORICAL') return 'SHIPMENT_NOT_READY_TO_SHIP';
  if (editTokSame_(ship.updated_at, internal.expected_updated_at) !== 'SAME') return 'EDIT_CONFLICT';
  if (typeof shipmentSourceDomain_ !== 'function' || shipmentSourceDomain_(ss, ship.source_warehouse_id) !== 'FACTORY') return 'SCHEDULED_PO_SOURCE_NOT_FACTORY';
  var led = scjLedger_(ss); if (!led) return 'CONFIRM_JOB_LEDGER_UNAVAILABLE';
  var mine = scjRows_(led).filter(function (j) { return scjStr_(j.shipment_id) === scjStr_(ship.shipment_id) && scjStr_(j.environment_id) === scjEnvironmentId_() && scjCounts_(j); });
  if (mine.some(function (j) { return SCJ_ACTIVE_[scjStr_(j.state)]; })) return 'SHIPMENT_CONFIRM_JOB_ACTIVE';
  if (scjFailedUnchanged_(scjNewest_(mine), ship.updated_at, 'SCHEDULER', '', '')) return 'SHIPMENT_CONFIRM_FAILED_UNCHANGED';
  return '';
}
// Reuse the manual FIFO writer, only AFTER the ordinary accept preflight identified missing PO lineage.
// This never dispatches. A lost/partial preparation is held for review, not blindly retried.
function scjScheduledAccept_(body, day) {
  var internal = { source: 'SCHEDULER', run_key: day };
  var first = scjUnwrap_(handleShipmentConfirmAccept_(body, internal));
  if (first.accepted || first.code !== 'SHIPMENT_PO_ALLOCATION_MISSING') return first;
  if (typeof SLA_SCHEDULED_PREP_BUILD_ === 'undefined' || SLA_SCHEDULED_PREP_BUILD_ !== 'SCHEDULED-PO-PREP-20261210-V1' || typeof handleGenerateShipmentLineAllocations_ !== 'function')
    return { accepted: false, code: 'SCHEDULED_PO_PREP_UNAVAILABLE', error: 'Update 32 and 89 together. No PO allocation was prepared.' };
  var ss = SpreadsheetApp.getActiveSpreadsheet(), ship = scjShipment_(ss, body.shipment_id);
  if (!ship.ok) return { accepted: false, code: ship.code };
  var fence = { scheduler_prepare: true, database_id: ss.getId(), expected_updated_at: body.expected_updated_at };
  var facts = { shipment_id: body.shipment_id, status: ship.sc('status'), record_origin: ship.sc('record_origin'), source_warehouse_id: ship.sc('source_warehouse_id'), updated_at: ship.raw('updated_at') };
  var blocked = scjScheduledPrepareGuard_(ss, facts, fence);
  if (blocked) return { accepted: false, code: blocked };
  var mark, prepared;
  try {
    mark = kmSrcRevMark_('generateShipmentLineAllocations', { shipment_id: body.shipment_id });
    prepared = scjUnwrap_(handleGenerateShipmentLineAllocations_({ shipment_id: body.shipment_id, actor: 'scheduler' }, fence));
  } catch (e) {
    return { accepted: false, code: 'SCHEDULED_PO_PREP_OUTCOME_UNKNOWN', error: 'PO preparation needs review: ' + String(e && e.message || e).slice(0, 160), po_preparation: 'UNKNOWN', zero_write: null };
  } finally { if (mark) kmSrcRevBump_(mark); }
  if (!prepared || prepared.success !== true) {
    var error = scjStr_(prepared && (prepared.code || prepared.error));
    return { accepted: false, code: prepared && prepared.stage === 'lock' ? 'CONFIRM_JOB_LOCK_UNAVAILABLE' : error || 'SCHEDULED_PO_PREP_FAILED',
      error: scjStr_(prepared && (prepared.message || prepared.error)), po_preparation: prepared && prepared.zero_write === true ? 'BLOCKED_ZERO_WRITE' : 'UNKNOWN', zero_write: prepared && prepared.zero_write === true ? true : null };
  }
  var result = scjUnwrap_(handleShipmentConfirmAccept_(body, internal));
  result.po_preparation = 'PREPARED'; result.zero_write = false; result.business_writes = null;
  return result;
}
function scjScanOutcome_(result) {
  if (result && result.reason === 'ALREADY_RAN' && result.last_run) {
    var previous = scjScanOutcome_({ ran: true, success: true, run: result.last_run });
    return 'ALREADY_RAN_' + previous;
  }
  if (!result || !result.ran) return 'SKIPPED';
  if (!result.success) return 'BUSINESS_FAILURE';
  var r = result.run || {};
  if (!r.finished_at || r.stopped_reason) return 'SCAN_INCOMPLETE';
  if (r.failed) return 'PARTIAL_FAILURE';
  if (r.accepted || r.existing) return 'QUEUED_CHECK_JOB_STATUS';
  if (r.items && r.items.some(function (i) { return i.outcome === 'SKIPPED' && i.code !== 'SHIPMENT_NOT_READY_TO_SHIP'; })) return 'BLOCKED_NO_JOBS_QUEUED';
  return 'ZERO_ELIGIBLE';
}
function runDailyShipmentConfirmScan() {
  var start = scjNowMs_(), result, evaluation = scjReadDueEvaluation_();
  scjAudit_('scan', { phase: 'START', started_at: scjIso_(start), due_evaluation: evaluation });
  try { result = scjScan_({ manual: false }); return result; }
  catch (e) { result = { success: false, reason: 'SCAN_EXCEPTION' }; throw e; }
  finally { scjAudit_('scan', Object.assign({ phase: result && result.reason === 'DISABLED' ? 'SKIPPED' : 'END', started_at: scjIso_(start), finished_at: scjIso_(scjNowMs_()), duration_ms: scjNowMs_() - start,
    business_outcome: scjScanOutcome_(result), reason: result && result.reason || '', due_evaluation: result && result.due_evaluation || evaluation, scan: scjScanSummary_(result) }, result && result.run ? { scanned: result.run.scanned, accepted: result.run.accepted, existing: result.run.existing, skipped: result.run.skipped, failed: result.run.failed, stopped_reason: result.run.stopped_reason } : {})); }
}
// Review #7: ms until today's scan is due (0 = due now or resumable), null = nothing pending today (OFF, or today's run finished).
function scjScanDueInMs_() {
  var cfg = scjScanConfig_(); if (!cfg || cfg.enabled !== true) return null;
  var now = scjNowMs_(), stamp = scjIso_(now), day = stamp.slice(0, 10), last;
  try { last = scjJson_(PropertiesService.getScriptProperties().getProperty(SCJ_SCAN_PROP_)); } catch (e) { return null; }
  if (last && last.run_key === day) { if (last.finished_at) { if (scjScanCountsForWindow_(last, day, cfg)) return null; } else { var age = now - scjInt_(last.started_ms); return age >= SCJ_SCAN_STALE_MS_ ? 0 : SCJ_SCAN_STALE_MS_ - age; } }
  var sec = scjInt_(stamp.slice(11, 13)) * 3600 + scjInt_(stamp.slice(14, 16)) * 60 + scjInt_(stamp.slice(17, 19)), due = scjInt_(cfg.hour) * 3600 + scjInt_(cfg.minute) * 60;
  return sec >= due ? 0 : (due - sec) * 1000;
}
// One bounded same-day follow-up tick through the worker handler, only when no worker wake-up is pending (the worker re-plans its own wake).
function scjScanFollowUp_(ms) {
  var wake = scjEnsureWorkerTrigger_(ms);
  if (!wake.ok && wake.code === 'CONFIRM_JOB_LOCK_UNAVAILABLE') return scjAddWorkerTrigger_(ms);
  return wake;
}
function handleShipmentConfirmScanRunNow_(body) { return jsonResponse_(scjScan_({ manual: true })); }
function scjScanSave_(P, run) {
  var copy = JSON.parse(JSON.stringify(run)); copy.items = copy.items.slice(0, SCJ_SCAN_MAX_ITEMS_);
  var s = JSON.stringify(copy); while (s.length > 8000 && copy.items.length) { copy.items.pop(); s = JSON.stringify(copy); }
  P.setProperty(SCJ_SCAN_PROP_, s);
  scjAudit_('scan', { phase: 'CHECKPOINT', run_key: run.run_key, scanned: run.scanned, accepted: run.accepted, existing: run.existing, skipped: run.skipped, failed: run.failed, stopped_reason: run.stopped_reason, finished_at: run.finished_at });
}
// Review nit (F-QUEUE): after this run's own CONFIRM_JOB_OUTCOME_UNKNOWN, the same-request-id retry answers the row that did land as existing.
// It is this run's acceptance when it is a SCHEDULER job accepted on this Taipei day (the request id SCAN-<day>-<sid> is unique per day).
function scjScanOwnUnproven_(q, run, sid, day, job) {
  var prior = false; (run.items || []).forEach(function (it) { if (it.shipment_id === sid && it.code === 'CONFIRM_JOB_OUTCOME_UNKNOWN') prior = true; });
  return !!(q.unknown || prior) && scjStr_(job.source) === 'SCHEDULER' && scjStr_(job.accepted_at).slice(0, 10) === day;
}
function scjScanCountsForWindow_(last, day, cfg) {
  if (!last || last.run_key !== day) return false;
  var window = day + ' ' + scjHm_(cfg.hour, cfg.minute);
  // Legacy records have no window identity. A completed morning test cannot consume a later scheduled window.
  var began = scjStr_(last.started_at);
  if (last.schedule_window && last.schedule_window !== window) return false;
  return !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(began) || began.slice(0,16) >= window;
}
function scjReadDueEvaluation_() {
  try { return scjDueEvaluation_(scjNowMs_(), scjScanConfig_(), scjJson_(PropertiesService.getScriptProperties().getProperty(SCJ_SCAN_PROP_))); }
  catch (e) { return { timezone: SCJ_TZ_, reason: 'DUE_EVALUATION_UNAVAILABLE' }; }
}
function scjDueEvaluation_(now, cfg, last) {
  var stamp = scjIso_(now), day = stamp.slice(0,10), due = cfg ? day + ' ' + scjHm_(cfg.hour,cfg.minute) : null;
  var same = !!(last && last.run_key === day), counted = same && scjScanCountsForWindow_(last,day,cfg || {});
  var reason = !cfg || cfg.enabled !== true ? 'DISABLED' : stamp.slice(0,16) < due ? 'NOT_DUE' : same && !last.finished_at ? 'IN_PROGRESS_OR_RESUMABLE' : counted ? 'ALREADY_RAN' : 'DUE';
  return { evaluated_at: stamp, timezone: SCJ_TZ_, scheduled_at: due, reason: reason, last_run_at: last && last.started_at || null,
    last_finished_at: last && last.finished_at || null, last_run_counts_for_window: counted,
    next_due_at: reason === 'DISABLED' ? null : reason === 'ALREADY_RAN' ? scjIso_(now + 86400000).slice(0,10) + ' ' + scjHm_(cfg.hour,cfg.minute) : due };
}
function scjScan_(o) {
  var now = scjNowMs_(), stamp = scjIso_(now), day = stamp.slice(0, 10), hm = stamp.slice(11, 16), cfg = scjScanConfig_();
  if (!cfg || cfg.enabled !== true) return { success: true, ran: false, reason: 'DISABLED' };   // OFF never scans - not a stale trigger, not Run Now (12.6)
  if (!o.manual && hm < scjHm_(cfg.hour, cfg.minute)) { var din = scjScanDueInMs_(); if (din !== null) scjScanFollowUp_(din + 30000); var earlyLast = scjJson_(PropertiesService.getScriptProperties().getProperty(SCJ_SCAN_PROP_)); return { success: true, ran: false, reason: 'NOT_DUE', run_key: day, due_at: scjHm_(cfg.hour, cfg.minute), due_evaluation: scjDueEvaluation_(now,cfg,earlyLast) }; }
  var P = PropertiesService.getScriptProperties();
  var cl = scjLocked_(function () {
    var last = scjJson_(P.getProperty(SCJ_SCAN_PROP_)), done = Object.create(null);
    if (last && last.run_key === day && last.finished_at && !scjScanCountsForWindow_(last, day, cfg)) last = null;
    if (last && last.run_key === day) {
      if (last.finished_at) return { dup: 'ALREADY_RAN', last: last };
      if (now - scjInt_(last.started_ms) < SCJ_SCAN_STALE_MS_) return { dup: 'IN_PROGRESS', last: last };
      (last.items || []).forEach(function (it) { if (it.outcome !== 'RETRY_LATER') done[it.shipment_id] = 1; });   // re-review T: a lock-busy candidate is not done
    }
    var resumed = !!(last && last.run_key === day);
    var run = { run_key: day, schedule_window: day + ' ' + scjHm_(cfg.hour,cfg.minute), trigger: o.manual ? 'RUN_NOW' : 'SCHEDULE', started_at: stamp, started_ms: now, finished_at: '', resumed: resumed,
      scanned: resumed ? scjInt_(last.scanned) : 0, accepted: resumed ? scjInt_(last.accepted) : 0, existing: resumed ? scjInt_(last.existing) : 0,
      skipped: resumed ? scjInt_(last.skipped) : 0, failed: resumed ? scjInt_(last.failed) : 0, stopped_reason: '', items: resumed ? (last.items || []).slice() : [] };   // review #10: a resumed run keeps its earlier items
    scjScanSave_(P, run); return { run: run, done: done };
  });
  if (!cl.ok) { var sk0 = null; try { sk0 = scjJson_(P.getProperty(SCJ_SCAN_SKIP_PROP_)); } catch (eR) {}
    var fu = (sk0 && sk0.run_key === day) ? scjInt_(sk0.follow_ups) : 0, arm = !o.manual && fu < SCJ_SCAN_BUSY_FOLLOWUPS_;   // REV6 busy recovery: a direct timer tick arms a same-day follow-up (counted, see SCJ_SCAN_BUSY_FOLLOWUPS_); Run Now reports busy to the operator
    if (arm) fu++;
    try { P.setProperty(SCJ_SCAN_SKIP_PROP_, JSON.stringify({ run_key: day, at: stamp, reason: cl.code, trigger: o.manual ? 'RUN_NOW' : 'SCHEDULE', follow_ups: fu })); } catch (eK) {}
    if (arm) { var en = scjEnsureWorkerTrigger_(SCJ_LOCK_BACKOFF_MS_); if (!(en && en.ok && en.value)) scjReplaceWorkerTrigger_(SCJ_LOCK_BACKOFF_MS_, true); }   // the lock is busy: arm without it, as the worker does (re-review N1); the worker tick runs the due scan. Known low-risk (pre-existing, REV6 nit 2): two unlocked scjReplaceWorkerTrigger_ calls that interleave can delete each other's trigger and leave 0; recovery is the next worker run's scjNextWake_
    return { success: false, ran: false, reason: cl.code, run_key: day }; }   // T review: recorded, visible in shipment.confirm.scan.status.last_skip
  if (cl.value.dup) return { success: true, ran: false, reason: cl.value.dup, run_key: day, last_run: cl.value.last };
  var run = cl.value.run, done = cl.value.done, deadline = now + SCJ_WORKER_BUDGET_MS_;
  function stop(code) { run.stopped_reason = code; run.finished_at = scjIso_(scjNowMs_()); scjScanSave_(P, run); return { success: false, ran: true, reason: code, run: run }; }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!scjLedger_(ss)) return stop('CONFIRM_JOB_LEDGER_UNAVAILABLE');
  if (!scjEnvironmentId_()) return stop('ENVIRONMENT_UNPROVEN');
  if (typeof rtrProductionTargetCheck_ === 'function' && typeof RTR_PRODUCTION_PROFILE_ !== 'undefined') { var g = rtrProductionTargetCheck_(); if (g) return stop(g.code); }
  var sh = ss.getSheetByName('shipments'); if (!sh) return stop('SHIPMENTS_SHEET_MISSING');
  var t = shipmentReadSheet_(sh), ic = t.col('shipment_id'), sc = t.col('status'), uc = t.col('updated_at'), cands = [], seen = Object.create(null);
  for (var r = 1; ic >= 0 && sc >= 0 && r < t.rows.length; r++) {
    var sid = scjStr_(t.rows[r][ic]), st = scjStr_(t.rows[r][sc]).toLowerCase();
    if (!sid || seen[sid] || done[sid] || st === 'cancelled' || csdIsDispatchedStatus_(st)) continue;
    seen[sid] = 1; cands.push({ sid: sid, rev: uc >= 0 ? editTok_(t.rows[r][uc]) : '' });
  }
  cands.sort(function (a, b) { return a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0; });
  var queue = cands.map(function (x) { return { c: x, tries: 0 }; });
  var halt = false;   // F-QUEUE: WORKER_UNSCHEDULABLE holds the rest of this run (zero write) for the same-day resume
  while (queue.length && !halt) {
    if (scjNowMs_() + 60000 >= deadline) { run.stopped_reason = 'SCAN_BUDGET_EXHAUSTED'; break; }   // leave room for one acceptance and its checkpoint
    var q = queue.shift(), c = q.c, item = { shipment_id: c.sid, outcome: '', code: '' }, res;
    try {
      res = scjScheduledAccept_({ contract_version: SCJ_CONTRACT_, shipment_id: c.sid, expected_updated_at: c.rev,
        request_id: ('SCAN-' + day + '-' + c.sid).replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 80), route_mode: '', actor: 'scheduler' }, day);
      if (!res.accepted && scjHas_(SCJ_SCAN_RETRY_CODES_, res.code)) {   // re-review T + F-QUEUE: a busy lock / an unproven queue write is not a skip - bounded in-run retry (same request id), then same-day resume
        if (res.code === 'CONFIRM_JOB_OUTCOME_UNKNOWN') q.unknown = true;
        if (q.tries < SCJ_SCAN_LOCK_RETRIES_) { q.tries++; try { Utilities.sleep(2000 * q.tries); } catch (eS) {} queue.push(q); continue; }
        item.outcome = 'RETRY_LATER'; item.code = res.code;
      }
      else if (!res.accepted && res.code === 'WORKER_UNSCHEDULABLE') { item.outcome = 'RETRY_LATER'; item.code = res.code; halt = true;   // F-QUEUE: no row written; the next card would meet the same refusal
        run.note = 'WORKER_UNSCHEDULABLE: no background worker could be scheduled; the remaining cards were held and will resume once a worker can be scheduled (same Taipei day, same run).'; }
      else if (res.accepted && res.existing && res.job && scjScanOwnUnproven_(q, run, c.sid, day, res.job)) { run.accepted++; item.outcome = 'ACCEPTED'; item.recovered = 'CONFIRM_JOB_OUTCOME_UNKNOWN'; }   // review nit: the scan's own unproven row, answered on the same-request-id retry, is this run's acceptance
      else if (res.accepted && !res.existing) { run.accepted++; item.outcome = 'ACCEPTED'; }
      else if (res.accepted) { run.existing++; item.outcome = 'EXISTING'; item.code = res.job ? res.job.state : ''; }
      else { run.skipped++; item.outcome = 'SKIPPED'; item.code = scjStr_(res.code || res.error); item.reason = scjStr_(res.reason || res.error || (res.preflight && (res.preflight.reason || res.preflight.code)) || '').slice(0, 240); }
      if (res.po_preparation) item.po_preparation = res.po_preparation;
      if (res.missing && res.missing.length) item.missing = res.missing.slice(0, 12);
      if (res.blockers && res.blockers.length) item.blocker_codes = res.blockers.slice(0, 8).map(function (b) { return scjStr_(b.code || b.reason).slice(0, 100); });
      if (res.job) item.job_id = res.job.job_id;
      if (res.accepted && res.warning && res.warning.code) item.warning = scjStr_(res.warning.code);   // F-QUEUE: WORKER_WAKE_UNPROVEN - accepted (read back), the wake-up is unproven
    } catch (e) { run.failed++; item.outcome = 'FAILED'; item.code = 'SCAN_EXCEPTION'; item.message = String(e && e.message || e).slice(0, 200); }   // one shipment never stops the batch
    var at = -1; for (var k = 0; k < run.items.length; k++) if (run.items[k].shipment_id === c.sid) at = k;
    if (at >= 0) run.items[at] = item; else { run.items.push(item); run.scanned++; }   // a resumed RETRY_LATER item is replaced, not counted twice
    if (item.outcome === 'SKIPPED' && (scjHas_(SCJ_SCAN_STOP_CODES_, item.code) || scjHas_(SCJ_SCAN_STOP_CODES_, item.reason))) return stop(scjHas_(SCJ_SCAN_STOP_CODES_, item.code) ? item.code : item.reason);   // environment-level: stop, never "skip past" a global guard
    scjAudit_('scan_item', Object.assign({ phase: 'RESULT', run_key: day }, item));
    scjScanSave_(P, run);
  }
  run.retry_later = run.items.filter(function (it) { return it.outcome === 'RETRY_LATER'; }).length;
  if (!run.stopped_reason && run.retry_later) run.stopped_reason = 'SCAN_LOCK_RETRY_PENDING';   // same run key, resumed after the stale window. The name is the page contract (RV4: 'will retry today'); the item code says why (lock / OUTCOME_UNKNOWN / WORKER_UNSCHEDULABLE)
  if (!run.stopped_reason) run.finished_at = scjIso_(scjNowMs_());
  scjScanSave_(P, run);
  if (run.stopped_reason === 'SCAN_BUDGET_EXHAUSTED' || run.stopped_reason === 'SCAN_LOCK_RETRY_PENDING') scjScanFollowUp_(SCJ_SCAN_STALE_MS_ + 30000);   // review #7: resumed the same Taipei day
  return { success: true, ran: true, run: run };
}
function handleShipmentConfirmScanStatus_(body) {
  var last = null; try { last = scjJson_(PropertiesService.getScriptProperties().getProperty(SCJ_SCAN_PROP_)); } catch (e) {}
  var cfg = scjScanConfig_(), live = null, led = null;
  try { led = scjLedger_(SpreadsheetApp.getActiveSpreadsheet()); } catch (e) {}
  if (last && led) {
    live = { completed: 0, running: 0, retry_pending: 0, failed: 0 };
    scjRows_(led).forEach(function (o) {
      if (scjStr_(o.run_key) !== last.run_key) return;
      var s = scjStr_(o.state);
      if (s === 'COMPLETED') live.completed++; else if (s === 'RETRY_PENDING') live.retry_pending++;
      else if (SCJ_ACTIVE_[s]) live.running++; else live.failed++;
    });
  }
  var evaluation = scjDueEvaluation_(scjNowMs_(), cfg, last), hint = evaluation.next_due_at ? evaluation.next_due_at + ' (best effort)' : null;
  return jsonResponse_({ success: true, read_only: true, enabled: !!(cfg && cfg.enabled === true), schedule: cfg ? { hour: cfg.hour, minute: cfg.minute, frequency: cfg.frequency } : null,
    last_run: last, jobs_of_last_run: live, next_run_hint: hint, due_evaluation: evaluation,
    scan_summary: scjScanSummary_(last ? { run: last } : null),
    unresolved_documents: led ? scjUnresolvedDocuments_(led, scjEnvironmentId_()) : null,
    last_skip: (function () { try { return scjJson_(PropertiesService.getScriptProperties().getProperty(SCJ_SCAN_SKIP_PROP_)); } catch (e) { return null; } })(),
    progress_patch: SCJ_PROGRESS_PATCH_,
    last_worker_run: scjJson_(PropertiesService.getScriptProperties().getProperty('SCJ_LAST_WORKER_V1')),
    last_document_run: scjJson_(PropertiesService.getScriptProperties().getProperty('SCJ_LAST_DOCUMENT_V1')),
    contract: SCJ_CONTRACT_ });
}
