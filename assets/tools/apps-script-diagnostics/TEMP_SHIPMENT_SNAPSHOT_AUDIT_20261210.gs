// Editor-only, read-only audit for the reported documents-only failure. No deployment is required.
function auditFBA15GMX418RReadOnly20261210() {
  var sid = 'SH-A6262AC2-E', external = 'FBA15GMX418R';
  var ss = SpreadsheetApp.openById(prodExpectedDbId_());
  function find() { return sfoReadTable_(ss, 'shipments', []).filter(function(r) { return sfoStr_(r.shipment_id) === sid; })[0]; }
  function revision(r) { return sfoStr_(r && r.updated_at); }
  function summary(r) {
    if (!r) return null;
    var out = {};
    ['ok', 'error', 'reason', 'stage', 'correction', 'proof', 'validated_digest', 'rebuilt_digest'].forEach(function(k) {
      if (r[k] !== undefined) out[k] = typeof r[k] === 'boolean' ? r[k] : String(r[k]).slice(0, 350);
    });
    if (r.blockers) out.blockers = r.blockers.slice(0, 12).map(function(b) {
      return { reason: b.reason, class_key: b.class_key, problems: (b.problems || []).slice(0, 8).map(function(p) { return String(p).slice(0, 220); }) };
    });
    if (r.mismatches) out.mismatches = r.mismatches.slice(0, 12);
    return out;
  }
  var row = find();
  if (!row || sfoStr_(row.external_shipment_id) !== external) throw new Error('SHIPMENT_IDENTITY_MISMATCH: nothing changed');
  var before = revision(row), snapshot = docReadSnapshot_(ss, sid);
  var out = { read_only: true, business_writes: 0, shipment: external, shipment_id: sid,
    db_status: sfoStr_(row.status), source_revision: before, snapshot_present: !!snapshot,
    confirm_proof_present: !!sfoStr_(row.final_output_validated_digest),
    patch: typeof SCJ_PROGRESS_PATCH_ === 'undefined' ? 'NOT_AVAILABLE' : SCJ_PROGRESS_PATCH_ };
  if (snapshot) out.snapshot_status = sfoStr_(snapshot.header && snapshot.header.status);
  try { out.snapshot_retry_check = summary(sfoRetryBuild_(ss, sid)); }
  catch (e) { out.snapshot_retry_check = { ok: false, error: String(e && e.message || e).slice(0, 500) }; }
  var docs = dgsGeneratedFor_(ss, 'shipment', sid);
  out.document_count = docs.length;
  out.document_states = docs.slice(0, 12).map(function(d) { return { document_type: d.document_type, status: d.status }; });
  var after = find();
  if (!after || revision(after) !== before || sfoStr_(after.status) !== sfoStr_(row.status) ||
      sfoStr_(after.final_output_validated_digest) !== sfoStr_(row.final_output_validated_digest)) {
    out.snapshot_retry_check = null; out.verdict = 'INCONCLUSIVE_SOURCE_CHANGED';
  } else out.verdict = out.snapshot_retry_check && out.snapshot_retry_check.ok ? 'SNAPSHOT_REBUILD_PROOF_VALID' : 'SNAPSHOT_REBUILD_BLOCKED';
  Logger.log(JSON.stringify(out));
  return out;
}
