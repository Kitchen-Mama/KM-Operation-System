// Editor-run diagnostic only. No writes, trigger installation, scan, dispatch or document generation.
function auditShipmentAutomationReadOnly20261210() {
  var raw = handleShipmentConfirmScanStatus_({}), report = raw;
  if (raw && typeof raw.getContent === 'function') report = JSON.parse(raw.getContent());
  var result = { read_only: true, business_writes: 0, scope: 'EDITOR_HEAD_SOURCE_NOT_DEPLOYMENT',
    patch: typeof SCJ_PROGRESS_PATCH_ === 'undefined' ? '' : SCJ_PROGRESS_PATCH_,
    enabled: report.enabled, schedule: report.schedule, due_evaluation: report.due_evaluation || null, scan_summary: report.scan_summary || null,
    last_run: report.last_run || null, jobs_of_last_run: report.jobs_of_last_run || null,
    unresolved_documents: report.unresolved_documents || null, last_worker_run: report.last_worker_run || null,
    last_document_run: report.last_document_run || null, next_run_hint: report.next_run_hint || '' };
  console.log(JSON.stringify(result)); return result;
}
function auditShipmentAutomationReadOnly20261211() { return auditShipmentAutomationReadOnly20261210(); }
