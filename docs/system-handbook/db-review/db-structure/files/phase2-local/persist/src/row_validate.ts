// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// Run-time validators for every JSON row the DB adapters read from psql (P2-INTEGRATION-02, agent B). psql returns
// json_agg text; JSON.parse gives `unknown`. Each validator checks the row field by field and returns a NEW typed object
// built from the checked values: no `JSON.parse(...) as T`, no cast. A missing field, a wrong type or an out-of-range
// value throws RowValidationError (a PersistError, definite = true: a read that is refused had no effect). Nothing is
// coerced: a missing value never becomes '' and a string never becomes a number. Required text fields (textReq) treat
// NULL, '' and whitespace-only as missing (G7, P2-DB-RECONCILE) without trimming the value.
// Use: session.rowsAs(sql, checkX) / conn.rowsAs(sql, checkX) (pg_session.ts), or checkX(value, index) directly.
//   source rows  : checkHeaderRow, sourceRowCheck(table, header), checkSourceVersionRow  (used by db_source.ts)
//   job rows     : checkJobRow, checkAttemptRow, checkHistoryRow, checkRecordRow          (for pg_store.ts, agent A)
//   receipt/outbox: checkCommandReceiptRow, checkOutboxEventRow, checkContentClaimRow, checkLeaseAcquireRow,
//                  checkLocalArtifactRow, checkArtifact                                     (for pg_store / outbox)
// Extra columns on job / outbox rows are tolerated (later additive migrations add nullable columns) and reported by
// extraKeys(); source rows are strict (a key outside the header and the known sys_* set is refused).
import { PersistError } from './contract.ts';

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export class RowValidationError extends PersistError {
  constructor(code: string, kind: string, index: number, field: string, expected: string, got: unknown) {
    super(code, true, kind + '[' + index + '].' + field + ': expected ' + expected + ', got ' + describe(got),
      { kind, index, field, expected, got: describe(got) });
  }
}
function describe(v: unknown): string {
  if (v === undefined) return 'missing';
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'string') return 'string(' + JSON.stringify(v.length > 40 ? v.slice(0, 40) + '...' : v) + ')';
  return typeof v;
}

// ------------------------------------------------------------------------------------------------ field primitives
const ROW = 'ROW_INVALID';
export function isRecord(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v); }
export function obj(v: unknown, kind: string, i: number, code: string = ROW): Record<string, unknown> {
  if (!isRecord(v)) throw new RowValidationError(code, kind, i, '(row)', 'object', v);
  return v;
}
function has(o: Record<string, unknown>, k: string): boolean { return Object.prototype.hasOwnProperty.call(o, k); }
function get(o: Record<string, unknown>, k: string, kind: string, i: number, code: string): unknown {
  if (!has(o, k)) throw new RowValidationError(code, kind, i, k, 'present', undefined);
  return o[k];
}
export function text(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): string {
  const v = get(o, k, kind, i, code);
  if (typeof v !== 'string') throw new RowValidationError(code, kind, i, k, 'string', v);
  return v;
}
/**
 * G7 (P2-DB-RECONCILE): a required text value is MISSING when it is null / undefined, '' or whitespace-only. Whitespace =
 * what ECMAScript String.prototype.trim removes; SQL staging.km_is_missing (migration 0013) uses the same set (the
 * real-DB test reconcile_db.test.cjs compares both over every BMP code point). Check only: the value is never trimmed.
 */
export function isMissingText(v: unknown): boolean { return v === null || v === undefined || (typeof v === 'string' && v.trim() === ''); }
/** required text: a string that is not missing (G7). Returns the ORIGINAL string unchanged (no trim). */
export function textReq(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): string {
  const v = text(o, k, kind, i, code);
  if (isMissingText(v)) throw new RowValidationError(code, kind, i, k, 'non-missing string (not empty or whitespace-only)', v);
  return v;
}
export function textN(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): string | null {
  const v = get(o, k, kind, i, code);
  if (v !== null && typeof v !== 'string') throw new RowValidationError(code, kind, i, k, 'string|null', v);
  return v;
}
export function textRe(o: Record<string, unknown>, k: string, re: RegExp, kind: string, i: number, code: string = ROW): string {
  const v = text(o, k, kind, i, code);
  if (!re.test(v)) throw new RowValidationError(code, kind, i, k, 'string matching ' + String(re), v);
  return v;
}
export function textReN(o: Record<string, unknown>, k: string, re: RegExp, kind: string, i: number, code: string = ROW): string | null {
  const v = textN(o, k, kind, i, code);
  if (v !== null && !re.test(v)) throw new RowValidationError(code, kind, i, k, 'null or string matching ' + String(re), v);
  return v;
}
export function int(o: Record<string, unknown>, k: string, kind: string, i: number, min: number, code: string = ROW): number {
  const v = get(o, k, kind, i, code);
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) throw new RowValidationError(code, kind, i, k, 'safe integer >= ' + min, v);
  return v;
}
export function intN(o: Record<string, unknown>, k: string, kind: string, i: number, min: number, code: string = ROW): number | null {
  const v = get(o, k, kind, i, code);
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) throw new RowValidationError(code, kind, i, k, 'null or safe integer >= ' + min, v);
  return v;
}
export function bool(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): boolean {
  const v = get(o, k, kind, i, code);
  if (typeof v !== 'boolean') throw new RowValidationError(code, kind, i, k, 'boolean', v);
  return v;
}
/** timestamptz as produced by to_jsonb / json_agg: an ISO-8601 string that Date.parse accepts. */
export function ts(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): string {
  const v = text(o, k, kind, i, code);
  if (!Number.isFinite(Date.parse(v))) throw new RowValidationError(code, kind, i, k, 'timestamp', v);
  return v;
}
export function tsN(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): string | null {
  const v = textN(o, k, kind, i, code);
  if (v !== null && !Number.isFinite(Date.parse(v))) throw new RowValidationError(code, kind, i, k, 'null or timestamp', v);
  return v;
}
export function isJson(v: unknown, depth: number = 0): v is Json {
  if (depth > 64) return false;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every((x) => isJson(x, depth + 1));
  if (isRecord(v)) return Object.keys(v).every((k) => isJson(v[k], depth + 1));
  return false;
}
export function jsonN(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): Json {
  const v = get(o, k, kind, i, code);
  if (!isJson(v)) throw new RowValidationError(code, kind, i, k, 'JSON value', v);
  return v;
}
function arr(o: Record<string, unknown>, k: string, kind: string, i: number, code: string = ROW): unknown[] {
  const v = get(o, k, kind, i, code);
  if (!Array.isArray(v)) throw new RowValidationError(code, kind, i, k, 'array', v);
  const out: unknown[] = v;
  return out;
}
/** keys of a row not in the validated set (informational: tolerated on job / outbox rows) */
export function extraKeys(v: unknown, known: ReadonlyArray<string>): string[] { return isRecord(v) ? Object.keys(v).filter((k) => known.indexOf(k) < 0) : []; }

const HEX64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

// ------------------------------------------------------------------------------------------------ source rows
export const SOURCE_TABLES = ['purchase_orders', 'purchase_order_lines', 'warehouses', 'sku_details', 'document_templates'] as const;
export type SourceTableName = (typeof SOURCE_TABLES)[number];
const SRC = 'SOURCE_ROW_INVALID';

/** information_schema header row { c: column_name } */
export function checkHeaderRow(v: unknown, i: number): { c: string } {
  const o = obj(v, 'source_header', i, 'SOURCE_HEADER_INVALID');
  return { c: textRe(o, 'c', /^[a-z_][a-z0-9_]{0,62}$/, 'source_header', i, 'SOURCE_HEADER_INVALID') };
}

/** engineering columns a source row may carry besides its header (to_jsonb minus sys_created_at / sys_updated_at) */
export interface SourceSys {
  sys_row_version: number; sys_origin: string; sys_import_batch_id: string | null; sys_source_sheet: string | null;
  sys_source_row_number: number | null; sys_row_id: number | null;
}
/** text = the server's r::text (canonical jsonb text): the exact bytes core.km_po_source_version digests for this row. */
export interface SourceRow { ord: number; cells: Record<string, string | null>; sys: SourceSys; text: string; }
const SYS_KEYS = ['sys_row_version', 'sys_origin', 'sys_import_batch_id', 'sys_source_sheet', 'sys_source_row_number', 'sys_row_id'];

/**
 * Validator of one core.km_source_rows() row { ord, r } for `table` with business header `header`:
 * every header column must be present in r and be a string or null (all business columns are text); the sys_* columns
 * must have their engineering types; any other key is refused. NULL stays null here (the grid layer decides).
 */
export function sourceRowCheck(table: SourceTableName, header: ReadonlyArray<string>): (v: unknown, i: number) => SourceRow {
  const kind = 'source.' + table;
  return (v: unknown, i: number): SourceRow => {
    const o = obj(v, kind, i, SRC);
    const ord = int(o, 'ord', kind, i, 1, SRC);
    const r = obj(get(o, 'r', kind, i, SRC), kind, i, SRC);
    const cells: Record<string, string | null> = {};
    for (const h of header) cells[h] = textN(r, h, kind, i, SRC);
    const sysVersion = int(r, 'sys_row_version', kind, i, 1, SRC);
    const sysOrigin = textRe(r, 'sys_origin', /^(MIGRATED|SERVER_COMMAND|SYNTHETIC_TEST)$/, kind, i, SRC);
    const sys: SourceSys = {
      sys_row_version: sysVersion, sys_origin: sysOrigin, sys_import_batch_id: textN(r, 'sys_import_batch_id', kind, i, SRC),
      sys_source_sheet: textN(r, 'sys_source_sheet', kind, i, SRC), sys_source_row_number: intN(r, 'sys_source_row_number', kind, i, 1, SRC),
      sys_row_id: has(r, 'sys_row_id') ? int(r, 'sys_row_id', kind, i, 1, SRC) : null
    };
    const stray = Object.keys(r).filter((k) => header.indexOf(k) < 0 && SYS_KEYS.indexOf(k) < 0);
    if (stray.length) throw new RowValidationError(SRC, kind, i, stray.join(','), 'only header + known sys_* columns', 'extra key');
    return { ord, cells, sys, text: text(o, 'rt', kind, i, SRC) };
  };
}

export interface SourceVersionTable { rows: number; digest: string; }
export interface SourceVersion { format: 'KM_SOURCE_VERSION_V1'; purchase_order_id: string; source_version: string; tables: Record<SourceTableName, SourceVersionTable>; }
/** core.km_po_source_version() / km_po_source_lock() result row { v: {...} } */
export function checkSourceVersionRow(v: unknown, i: number): SourceVersion {
  const kind = 'source_version';
  const o = obj(v, kind, i, 'SOURCE_VERSION_INVALID');
  const x = obj(get(o, 'v', kind, i, 'SOURCE_VERSION_INVALID'), kind, i, 'SOURCE_VERSION_INVALID');
  textRe(x, 'format', /^KM_SOURCE_VERSION_V1$/, kind, i, 'SOURCE_VERSION_INVALID');
  const t = obj(get(x, 'tables', kind, i, 'SOURCE_VERSION_INVALID'), kind, i, 'SOURCE_VERSION_INVALID');
  const tab = (name: SourceTableName): SourceVersionTable => {
    const e = obj(get(t, name, kind, i, 'SOURCE_VERSION_INVALID'), kind + '.' + name, i, 'SOURCE_VERSION_INVALID');
    return { rows: int(e, 'rows', kind + '.' + name, i, 0, 'SOURCE_VERSION_INVALID'), digest: textRe(e, 'digest', HEX64, kind + '.' + name, i, 'SOURCE_VERSION_INVALID') };
  };
  return {
    format: 'KM_SOURCE_VERSION_V1', purchase_order_id: textReq(x, 'purchase_order_id', kind, i, 'SOURCE_VERSION_INVALID'),
    source_version: textRe(x, 'source_version', /^sv1:[0-9a-f]{64}$/, kind, i, 'SOURCE_VERSION_INVALID'),
    tables: { purchase_orders: tab('purchase_orders'), purchase_order_lines: tab('purchase_order_lines'), warehouses: tab('warehouses'), sku_details: tab('sku_details'), document_templates: tab('document_templates') }
  };
}

// ------------------------------------------------------------------------------------------------ job rows (C 0008 + E 0009 + A 0010)
export interface JobRow {
  request_id: string; command: string; purchase_order_id: string; purchase_order_id_kind: 'string' | 'number'; state: string; reason: string | null;
  version: number; fence_token: number; request_canonical: string; request_sha256: string; request_label: string | null;
  legacy_source_checksum: string | null; source_digest_sha256: string | null; source_digest_format: string | null;
  source_version: string | null; template_key: string | null; template_version: string | null;
  render_key: string | null; file_name: string | null; artifact: Json; orphan_artifact: Json; receipt: Json;
  last_write_id: string | null; last_worker_id: string | null; current_attempt_no: number | null; created_at: string; updated_at: string;
  /** A 0010 (absent before 0010 is applied) */
  contract_version: string | null;
}
export const JOB_ROW_KEYS: ReadonlyArray<string> = ['request_id', 'command', 'purchase_order_id', 'purchase_order_id_kind', 'state', 'reason', 'version', 'fence_token',
  'request_canonical', 'request_sha256', 'request_label', 'legacy_source_checksum', 'source_digest_sha256', 'source_digest_format', 'source_version', 'template_key',
  'template_version', 'render_key', 'file_name', 'artifact', 'orphan_artifact', 'receipt', 'last_write_id', 'last_worker_id', 'current_attempt_no', 'created_at', 'updated_at', 'contract_version'];
const STATES = /^(RESERVED|RENDER_PENDING|RETRYABLE|HOLD_UNKNOWN|DONE|REFUSED|HOLD_ORPHAN_DRIFT)$/;
export function checkJobRow(v: unknown, i: number): JobRow {
  const k = 'jobs.po_document_job';
  const o = obj(v, k, i);
  const kindText = textRe(o, 'purchase_order_id_kind', /^(string|number)$/, k, i);
  return {
    request_id: textRe(o, 'request_id', ID, k, i), command: textRe(o, 'command', /^PO_DOCUMENT_GENERATE_V1$/, k, i), purchase_order_id: textReq(o, 'purchase_order_id', k, i),
    purchase_order_id_kind: kindText === 'number' ? 'number' : 'string', state: textRe(o, 'state', STATES, k, i), reason: textN(o, 'reason', k, i),
    version: int(o, 'version', k, i, 1), fence_token: int(o, 'fence_token', k, i, 1), request_canonical: textReq(o, 'request_canonical', k, i),
    request_sha256: textRe(o, 'request_sha256', HEX64, k, i), request_label: textN(o, 'request_label', k, i),
    legacy_source_checksum: textReN(o, 'legacy_source_checksum', /^CS[0-9A-Fa-f]{8}$/, k, i), source_digest_sha256: textReN(o, 'source_digest_sha256', HEX64, k, i),
    source_digest_format: textN(o, 'source_digest_format', k, i), source_version: textN(o, 'source_version', k, i), template_key: textN(o, 'template_key', k, i),
    template_version: textN(o, 'template_version', k, i), render_key: textN(o, 'render_key', k, i), file_name: textN(o, 'file_name', k, i),
    artifact: jsonN(o, 'artifact', k, i), orphan_artifact: jsonN(o, 'orphan_artifact', k, i), receipt: jsonN(o, 'receipt', k, i),
    last_write_id: textN(o, 'last_write_id', k, i), last_worker_id: textN(o, 'last_worker_id', k, i), current_attempt_no: intN(o, 'current_attempt_no', k, i, 1),
    created_at: ts(o, 'created_at', k, i), updated_at: ts(o, 'updated_at', k, i),
    contract_version: has(o, 'contract_version') ? textReN(o, 'contract_version', /^PO_JOB_CONTRACT_V[0-9]+$/, k, i) : null
  };
}
export interface AttemptRow {
  request_id: string; attempt_no: number; worker_id: string; actor_id_claim: string | null; fence_token: number; opened_at: string; closed_at: string | null;
  outcome: string; detail: Json; phase: string | null;
}
export function checkAttemptRow(v: unknown, i: number): AttemptRow {
  const k = 'jobs.po_document_attempt';
  const o = obj(v, k, i);
  const outcome = textRe(o, 'outcome', /^[A-Z][A-Z0-9_]{0,63}$/, k, i);
  const closed = tsN(o, 'closed_at', k, i);
  if ((outcome === 'OPEN') !== (closed === null)) throw new RowValidationError(ROW, k, i, 'closed_at', 'NULL exactly when outcome = OPEN', closed);
  return {
    request_id: textRe(o, 'request_id', ID, k, i), attempt_no: int(o, 'attempt_no', k, i, 1), worker_id: textReq(o, 'worker_id', k, i),
    actor_id_claim: textN(o, 'actor_id_claim', k, i), fence_token: int(o, 'fence_token', k, i, 0), opened_at: ts(o, 'opened_at', k, i), closed_at: closed,
    outcome, detail: has(o, 'detail') ? jsonN(o, 'detail', k, i) : null,
    phase: has(o, 'phase') ? textReN(o, 'phase', /^(RESERVED|RENDER_PENDING|RENDER_OUTCOME_UNKNOWN)$/, k, i) : null
  };
}
export interface HistoryRow {
  history_id: number; request_id: string; from_state: string; to_state: string; version_after: number; fence_token: number; worker_id: string | null;
  attempt_no: number | null; reason: string | null; write_id: string | null; at: string;
}
export function checkHistoryRow(v: unknown, i: number): HistoryRow {
  const k = 'jobs.po_document_job_history';
  const o = obj(v, k, i);
  return {
    history_id: int(o, 'history_id', k, i, 1), request_id: textRe(o, 'request_id', ID, k, i), from_state: textReq(o, 'from_state', k, i), to_state: textRe(o, 'to_state', STATES, k, i),
    version_after: int(o, 'version_after', k, i, 1), fence_token: int(o, 'fence_token', k, i, 0), worker_id: textN(o, 'worker_id', k, i),
    attempt_no: intN(o, 'attempt_no', k, i, 1), reason: textN(o, 'reason', k, i), write_id: textN(o, 'write_id', k, i), at: ts(o, 'at', k, i)
  };
}
/** pg_store READ_RECORD_SQL row { job, attempts[], history[] } */
export interface RecordRow { job: JobRow; attempts: AttemptRow[]; history: HistoryRow[]; }
export function checkRecordRow(v: unknown, i: number): RecordRow {
  const k = 'registry.record';
  const o = obj(v, k, i);
  const job = checkJobRow(get(o, 'job', k, i, ROW), i);
  const attempts = arr(o, 'attempts', k, i).map((a, j) => checkAttemptRow(a, j));
  const history = arr(o, 'history', k, i).map((h, j) => checkHistoryRow(h, j));
  for (const a of attempts) if (a.request_id !== job.request_id) throw new RowValidationError(ROW, k, i, 'attempts.request_id', job.request_id, a.request_id);
  for (const h of history) if (h.request_id !== job.request_id) throw new RowValidationError(ROW, k, i, 'history.request_id', job.request_id, h.request_id);
  return { job, attempts, history };
}

// ------------------------------------------------------------------------------------------------ receipts / outbox / claims / lease
export interface CommandReceiptRow {
  receipt_id: string; command_type: string; idempotency_key: string; intent_hash: string; actor_id: string | null; outcome_class: string;
  entity_type: string | null; entity_id: string | null; version_after: number | null; business_writes: number | null; result: Json; version: number; created_at: string; updated_at: string;
}
export function checkCommandReceiptRow(v: unknown, i: number): CommandReceiptRow {
  const k = 'outbox.command_receipts';
  const o = obj(v, k, i);
  return {
    receipt_id: textRe(o, 'receipt_id', UUID, k, i), command_type: textReq(o, 'command_type', k, i), idempotency_key: textRe(o, 'idempotency_key', ID, k, i),
    intent_hash: textRe(o, 'intent_hash', HEX64, k, i), actor_id: textN(o, 'actor_id', k, i),
    outcome_class: textRe(o, 'outcome_class', /^(ACCEPTED|COMMITTED|REFUSED_VALIDATION|LOCK_BUSY|CONFIG_BLOCKED|FAILED_ROLLED_BACK|UNKNOWN)$/, k, i),
    entity_type: textN(o, 'entity_type', k, i), entity_id: textN(o, 'entity_id', k, i), version_after: intN(o, 'version_after', k, i, 0),
    business_writes: intN(o, 'business_writes', k, i, 0), result: jsonN(o, 'result', k, i), version: int(o, 'version', k, i, 1), created_at: ts(o, 'created_at', k, i), updated_at: ts(o, 'updated_at', k, i)
  };
}
export interface OutboxEventRow {
  event_id: string; event_type: string; aggregate_type: string; aggregate_id: string; dedupe_key: string; command_receipt_id: string | null; payload: Json;
  state: string; attempts: number; max_attempts: number; claim_epoch: number; lease_owner: string | null; lease_expires_at: string | null; next_attempt_at: string;
  last_error_code: string | null; version: number; created_at: string; updated_at: string; delivered_at: string | null;
}
export function checkOutboxEventRow(v: unknown, i: number): OutboxEventRow {
  const k = 'outbox.outbox_events';
  const o = obj(v, k, i);
  const state = textRe(o, 'state', /^(PENDING|CLAIMED|DELIVERED|FAILED_RETRYABLE|HOLD_UNKNOWN|DEAD)$/, k, i);
  const delivered = tsN(o, 'delivered_at', k, i);
  if ((state === 'DELIVERED') !== (delivered !== null)) throw new RowValidationError(ROW, k, i, 'delivered_at', 'set exactly when state = DELIVERED', delivered);
  const owner = textN(o, 'lease_owner', k, i), until = tsN(o, 'lease_expires_at', k, i);
  if (state === 'CLAIMED' && (owner === null || until === null)) throw new RowValidationError(ROW, k, i, 'lease_owner', 'lease owner + expiry when CLAIMED', owner);
  const payload = jsonN(o, 'payload', k, i);
  if (payload === null) throw new RowValidationError(ROW, k, i, 'payload', 'JSON (NOT NULL)', null);
  return {
    event_id: textRe(o, 'event_id', UUID, k, i), event_type: textReq(o, 'event_type', k, i), aggregate_type: textReq(o, 'aggregate_type', k, i), aggregate_id: textReq(o, 'aggregate_id', k, i),
    dedupe_key: textReq(o, 'dedupe_key', k, i), command_receipt_id: textReN(o, 'command_receipt_id', UUID, k, i), payload, state,
    attempts: int(o, 'attempts', k, i, 0), max_attempts: int(o, 'max_attempts', k, i, 1), claim_epoch: int(o, 'claim_epoch', k, i, 0), lease_owner: owner, lease_expires_at: until,
    next_attempt_at: ts(o, 'next_attempt_at', k, i), last_error_code: textN(o, 'last_error_code', k, i), version: int(o, 'version', k, i, 1),
    created_at: ts(o, 'created_at', k, i), updated_at: ts(o, 'updated_at', k, i), delivered_at: delivered
  };
}
export interface ContentClaimRow { purchase_order_id: string; content_digest_sha256: string; generation_no: number; request_id: string; claim_mode: 'FIRST' | 'REGENERATE'; regenerate_command_ref: string | null; created_at: string; }
export function checkContentClaimRow(v: unknown, i: number): ContentClaimRow {
  const k = 'jobs.po_document_content_claim';
  const o = obj(v, k, i);
  const mode = textRe(o, 'claim_mode', /^(FIRST|REGENERATE)$/, k, i);
  return {
    purchase_order_id: textReq(o, 'purchase_order_id', k, i), content_digest_sha256: textRe(o, 'content_digest_sha256', HEX64, k, i), generation_no: int(o, 'generation_no', k, i, 1),
    request_id: textRe(o, 'request_id', ID, k, i), claim_mode: mode === 'REGENERATE' ? 'REGENERATE' : 'FIRST', regenerate_command_ref: textN(o, 'regenerate_command_ref', k, i), created_at: ts(o, 'created_at', k, i)
  };
}
/** pg_store lease.acquire row { ok, token, exp_ms, took_over, holder, prev } */
export interface LeaseAcquireRow { ok: boolean; token: number | null; exp_ms: number; took_over: boolean; holder: string | null; prev: string | null; }
export function checkLeaseAcquireRow(v: unknown, i: number): LeaseAcquireRow {
  const k = 'jobs.lease_acquire';
  const o = obj(v, k, i);
  const okv = bool(o, 'ok', k, i), token = intN(o, 'token', k, i, 1);
  if (okv && token === null) throw new RowValidationError(ROW, k, i, 'token', 'token when ok', null);
  return { ok: okv, token, exp_ms: int(o, 'exp_ms', k, i, 0), took_over: bool(o, 'took_over', k, i), holder: textN(o, 'holder', k, i), prev: textN(o, 'prev', k, i) };
}
export interface LocalArtifactRow { render_key: string; artifact_id: string; adapter: 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE'; relative_path: string | null; bytes_sha256: string | null; created_at: string; }
export function checkLocalArtifactRow(v: unknown, i: number): LocalArtifactRow {
  const k = 'jobs.local_artifact';
  const o = obj(v, k, i);
  textRe(o, 'adapter', /^LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE$/, k, i);
  return { render_key: textReq(o, 'render_key', k, i), artifact_id: textReq(o, 'artifact_id', k, i), adapter: 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE',
    relative_path: textN(o, 'relative_path', k, i), bytes_sha256: textReN(o, 'bytes_sha256', HEX64, k, i), created_at: ts(o, 'created_at', k, i) };
}
/** artifact JSON (jobs.po_document_job.artifact / orphan_artifact): null, or an object with the three required strings. */
export interface ArtifactShape { document_id: string; render_key: string; file_name: string; extra: { [k: string]: Json }; }
export function checkArtifact(v: Json, field: string, i: number): ArtifactShape | null {
  if (v === null) return null;
  const k = 'artifact.' + field;
  const o = obj(v, k, i);
  const extra: { [k: string]: Json } = {};
  for (const key of Object.keys(o)) { const x = o[key]; if (['document_id', 'render_key', 'file_name'].indexOf(key) < 0 && isJson(x)) extra[key] = x; }
  return { document_id: textReq(o, 'document_id', k, i), render_key: textReq(o, 'render_key', k, i), file_name: textReq(o, 'file_name', k, i), extra };
}
