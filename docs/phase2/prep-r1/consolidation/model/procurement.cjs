'use strict';
// Synthetic reference model of the B3 contract. No writer, no trigger, no product code.
const HEADER_KEYS = ['company', 'currency', 'supplier_id', 'factory_id', 'warehouse_id'];
const blank = v => v === null || v === undefined || v === '';
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
function createRequest(id) { return { purchase_order_id: id, po_no: null, km_po_no: null, purchase_order_no: null, stage: 'REQUEST' }; }
function toPo(entity) { return { ...entity, stage: 'PO' }; }                               // same system ID, no PO number invented
function groupForPo(lines) {
  const groups = [], review = [], by = new Map();
  for (const l of lines) { if (blank(l.series_id)) review.push({ line: l.id, reason: 'SERIES_MISSING' }); else by.set(l.series_id, [...(by.get(l.series_id) || []), l]); }
  for (const [series_id, ls] of by) {
    const missing = HEADER_KEYS.filter(k => ls.some(l => blank(l[k]))), differs = HEADER_KEYS.filter(k => new Set(ls.map(l => l[k])).size > 1);
    if (missing.length || differs.length) review.push({ series_id, reason: 'NEEDS_DECISION', missing, differs, lines: ls.map(l => l.id) });
    else groups.push({ series_id, lines: ls.map(l => l.id) });
  }
  return { groups, review };
}
function balance(line, sources) {
  if (blank(line.ordered_qty) || sources.some(s => blank(s.allocated))) return { state: 'UNKNOWN_QTY' };
  const allocated = sum(sources, s => s.allocated), diff = line.ordered_qty - allocated;
  return diff === 0 ? { state: 'BALANCED', allocated } : diff > 0 ? { state: 'UNASSIGNED', allocated, qty: diff } : { state: 'OVER_ALLOCATED', allocated, qty: -diff };
}
function changeQty(line, sources, ordered_qty) { return { line: { ...line, ordered_qty }, sources, balance: balance({ ordered_qty }, sources) }; }   // sources untouched
function roundToCarton(demand, pack) { if (!(pack > 0)) return { state: 'PACK_UNKNOWN' }; const order = Math.ceil(demand / pack) * pack; return { state: 'OK', order, extra: order - demand, extraOwner: null }; }
function splitLine(line, sources, parts) {
  if (sum(parts, p => p.qty) !== line.ordered_qty) return { result: 'QTY_MISMATCH' };
  const moved = parts.flatMap(p => p.sources);
  for (const s of sources) if (sum(moved.filter(x => x.id === s.id), x => x.allocated) !== s.allocated) return { result: 'SOURCE_MISMATCH', source: s.id };
  if (moved.some(x => !sources.find(s => s.id === x.id))) return { result: 'SOURCE_MISMATCH' };
  return { result: 'OK', lines: parts.map((p, i) => ({ id: line.id + '-' + (i + 1), from: line.id, ordered_qty: p.qty, sources: p.sources })) };
}
function mapHeader(request, po, pairs) {
  const out = { ...po }, conflicts = [];
  for (const c of pairs) { if (blank(request[c])) continue; if (blank(po[c])) out[c] = request[c]; else if (po[c] !== request[c]) conflicts.push(c); }
  return { out, conflicts };
}
function gateP1(draft, lines) {
  const cols = { recommended_qty: 'recommended_qty', order_qty: 'order_qty', carton_qty: 'carton_qty', status: 'line_status', submitted_by: 'submitted_by', submitted_at: 'submitted_at', user_edited: 'user_edited', user_edited_by: 'user_edited_by', note: 'note' }, issues = [];
  for (const t of ['t1', 't2', 't3']) {
    const month = draft[t + '_month'], used = Object.keys(cols).some(c => !blank(draft[t + '_' + c]));
    if (blank(month)) { if (used) issues.push(t + ':NO_MONTH'); continue; }
    const hit = lines.filter(l => l.request_month === month);
    if (hit.length !== 1) { issues.push(t + ':LINES_' + hit.length); continue; }
    for (const [w, l] of Object.entries(cols)) if ((draft[t + '_' + w] ?? null) !== (hit[0][l] ?? null)) issues.push(t + ':' + w);
  }
  return { pass: issues.length === 0, issues };
}
// ---- future all-site reallocation command (contract only)
function submit(state, cmd) {
  if (!['AI_SUPPORT_SITE_INVENTORY', 'AI_SUPPORT_ORDER_PLANNING', 'DAILY_INTENT_1400'].includes(cmd.surface)) return { result: 'REJECTED_SURFACE', state };
  if (cmd.permission !== 'ALLOW') return { result: cmd.permission === 'DENY' ? 'DENIED' : 'PERMISSION_UNDECIDED', state };
  if (cmd.upstreamReady !== true) return { result: 'BLOCKED_UPSTREAM', state };
  const prior = state.runs.find(r => r.request_key === cmd.request_key);
  if (prior) return prior.input_version === cmd.input_version && prior.scope === cmd.scope ? { result: 'EXISTING', run: prior, state } : { result: 'REJECTED_DIFFERENT_CONTENT', state };
  const active = state.runs.find(r => r.status === 'RUNNING' && r.scope === cmd.scope);
  if (active) return { result: 'BUSY', run: active, state };
  const run = { request_key: cmd.request_key, scope: cmd.scope, surface: cmd.surface, input_version: cmd.input_version, status: 'RUNNING' };
  return { result: 'ACCEPTED', run, state: { ...state, runs: [...state.runs, run] } };
}
function finish(state, key, { currentInput, complete, rows, version }) {
  const run = state.runs.find(r => r.request_key === key && r.status === 'RUNNING'); if (!run) return { result: 'NOT_RUNNING', state };
  const status = complete === undefined ? 'UNKNOWN_OUTCOME' : currentInput !== run.input_version ? 'STALE_INPUT' : !complete ? 'FAILED' : 'COMPLETED';
  const runs = state.runs.map(r => r === run ? { ...r, status } : r);
  return { result: status, state: { ...state, runs, published: status === 'COMPLETED' ? { version, input_version: run.input_version, rows } : state.published } };
}
function view(state, cached) { return !state.published ? 'NO_RESULT' : cached.version === state.published.version ? 'CURRENT' : 'STALE_RELOAD'; }
module.exports = { createRequest, toPo, groupForPo, balance, changeQty, roundToCarton, splitLine, mapHeader, gateP1, submit, finish, view };
