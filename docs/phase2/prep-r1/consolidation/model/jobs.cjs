'use strict';
// Synthetic reference model of the B2 contract. Status vocabularies are always passed in, never assumed.
const blank = v => v === null || v === undefined || v === '';
function accept(jobs, req, uniqueScope) {
  if (!uniqueScope) return { result: 'SCOPE_UNDECIDED', jobs };                              // P-J1: scope of request_key not decided
  const hit = jobs.find(j => uniqueScope.every(k => j[k] === req[k]));
  if (!hit) return { result: 'ACCEPTED', jobs: [...jobs, { attempt_count: 0, generation: 0, dispatch_committed_at: null, completed_at: null, ...req }] };
  return hit.input_fingerprint === req.input_fingerprint ? { result: 'EXISTING', job: hit, jobs } : { result: 'REJECTED_DIFFERENT_CONTENT', jobs };
}
function facts(job, docs, docStatus) {
  const mine = docs.filter(d => d.job_id === job.job_id), replaced = new Set(mine.map(d => d.regenerated_from_document_id).filter(Boolean));
  const outputs = { ready: 0, failed: 0, unknown: 0, replaced: 0 };
  for (const d of mine) { if (replaced.has(d.document_id)) outputs.replaced++; else outputs[(docStatus && docStatus[d.status]) || 'unknown']++; }
  return { accepted: !blank(job.accepted_revision), dispatchCommitted: !blank(job.dispatch_committed_at), outputs };   // three independent facts
}
function commitDispatch(job, at) { return blank(job.dispatch_committed_at) ? { result: 'COMMITTED', job: { ...job, dispatch_committed_at: at } } : { result: 'ALREADY_COMMITTED', job }; }
function takeLease(job, now, until) { return !blank(job.lease_expires_at) && Date.parse(job.lease_expires_at) > Date.parse(now) ? { result: 'HELD', job } : { result: 'TAKEN', job: { ...job, generation: job.generation + 1, lease_expires_at: until, attempt_count: job.attempt_count + 1 } }; }
function workerWrite(job, generation, patch) { return generation === job.generation ? { result: 'WRITTEN', job: { ...job, ...patch } } : { result: 'STALE_WORKER', job }; }
function retryPlan(job, docs, wanted, docStatus) {
  const out = { repeatDispatch: blank(job.dispatch_committed_at), generate: [], needsReview: [] };
  for (const type of wanted) {
    const states = docs.filter(d => d.job_id === job.job_id && d.document_type === type).map(d => (docStatus && docStatus[d.status]) || 'unknown');
    if (states.includes('ready')) continue;
    (states.includes('unknown') ? out.needsReview : out.generate).push(type);               // unknown outcome is never blindly redone
  }
  return out;
}
function regenerate(docs, oldId, next) { return [...docs, { ...next, regenerated_from_document_id: oldId }]; }
function convertLegacy(row, evidence) {
  const out = { lease_expires_at: null, dispatch_committed_at: null, issues: [] };
  if (!blank(row.lease_until_ms)) { if (evidence && evidence.epochMs === true) out.lease_expires_at = new Date(Number(row.lease_until_ms)).toISOString(); else out.issues.push('TIME_BASIS_UNVERIFIED'); }
  if (!blank(row.dispatch_outcome)) out.issues.push('OUTCOME_HAS_NO_TIME');                 // never invent a commit time
  if (!blank(row.documents_json)) { try { const d = JSON.parse(row.documents_json); out.documents = Array.isArray(d) ? d.length : (out.issues.push('DOCUMENTS_NOT_A_LIST'), 0); } catch { out.issues.push('DOCUMENTS_UNREADABLE'); } }
  return out;
}
module.exports = { accept, facts, commitDispatch, takeLease, workerWrite, retryPlan, regenerate, convertLegacy };
