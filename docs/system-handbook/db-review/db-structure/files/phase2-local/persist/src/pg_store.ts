// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// PostgreSQL registry / lease / clock adapters for the PO document job over agent C's tables
// (db/migrations/0008_jobs_outbox_audit + persist/migrations/0009_persist_e). Shapes: ADAPTERS_V1 (contract.ts).
//
// registry.put(requestId, record, { expect_version, fence }) is ONE transaction:
//   [terminal only] command receipt + outbox event (DONE) -> job row INSERT (expect 0) or CAS UPDATE
//   (WHERE version = expect; C's trigger checks the CURRENT lease token = fencing, transition table, pins, terminal
//   immutability) -> attempts (insert / close, C's guard re-checks the lease token) -> [RENDER_PENDING] J6 content
//   claim -> [DONE + local artifact] jobs.local_artifact index -> [terminal] audit row -> COMMIT.
//   Receipt and outbox are written BEFORE the core write on purpose: a failing core write must roll them back.
// Errors: a refused statement => ROLLBACK => PersistError(code, definite: true). A failure while COMMIT is in flight
// => definite: false (REGISTRY_ACK_LOST). The returned ACK is a re-read of the committed row (carries last_write_id).
//
// Contract V2 (agent A, P2-INTEGRATION-01, 2026-12-18 b; CODE/contract/CONTRACT.md, persist 0010):
//   * attempts are stored AS THE JOB SAYS: outcome 'OPEN' + closed_at NULL + phase while open, the final outcome +
//     closed_at when closed. The former private mapping (UNSETTLED_ATTEMPT_OUTCOMES: RENDER_PENDING /
//     RENDER_OUTCOME_UNKNOWN stored as DB OPEN) is removed; an attempt whose outcome and closed_at disagree is refused
//     (REGISTRY_RECORD_INVALID, definite). The DB columns (outcome, phase, closed-ness) are authoritative on read.
//   * contract_version, source_version, template_key, template_version and the digest format (source_digest_format =
//     record.render_input_format; legacy pin without a format = V1) are written; legacy rows read back per the 0010 rule.
//   * Row validation (B R4, P2-INTEGRATION-02 row_validate.ts): every row this store reads goes through a runtime
//     validator before use: the record read (checkRecordRow: job + attempts + history), the writer's attempt re-read
//     (checkAttemptRow), lease acquire (checkLeaseAcquireRow), job.artifact / orphan_artifact (checkArtifact) and
//     job.receipt (receiptOf below). A row that fails is ROW_INVALID (definite); nothing is cast through unchecked.
//     Scalar answers of single-column statements (RETURNING version / receipt_id / generation_no ...) stay typed reads.
//   * Source version (B R3): the write that sets the source_version pin (first RENDER_PENDING carrying one) calls
//     db_source.verifySourceVersion inside this transaction; a source changed since the job's snapshot is refused
//     SOURCE_VERSION_DRIFT (definite, whole transaction rolled back) and the source rows stay share-locked to COMMIT.
import { createHash } from 'node:crypto';
import { PgSession, PgError, SessionLostError, SessionProvider, lit, jsonLit } from './pg_session.ts';
import type { RawConn, RowCheck } from './pg_session.ts';
import { verifySourceVersion } from './db_source.ts';
import { checkRecordRow, checkAttemptRow, checkLeaseAcquireRow, checkContentClaimRow, checkArtifact, RowValidationError, jsonN } from './row_validate.ts';
import type { JobRow, AttemptRow, HistoryRow, Json } from './row_validate.ts';
import { PersistError, isOpenAttempt, isAttemptPhase, pinnedRenderInputFormat, REUSE_REASON, RENDER_INPUT_FORMAT_V1 } from './contract.ts';
import type {
  JobRecord, JobAttempt, JobHistoryEntry, JobReceipt, JobState, RegistryAdapter, LeaseAdapter, LeaseResult, ClockAdapter,
  J6Conflict, PutFault, Artifact, AttemptPhase
} from './contract.ts';

export const COMMAND = 'PO_DOCUMENT_GENERATE_V1';
/** V1 render-input format (legacy rows); the record's own render_input_format is written since contract V2 */
export const RENDER_INPUT_FORMAT = RENDER_INPUT_FORMAT_V1;
const STATES: ReadonlyArray<JobState> = ['RESERVED', 'RENDER_PENDING', 'RETRYABLE', 'HOLD_UNKNOWN', 'DONE', 'REFUSED', 'HOLD_ORPHAN_DRIFT'];
const TERMINAL: ReadonlyArray<JobState> = ['DONE', 'REFUSED', 'HOLD_ORPHAN_DRIFT'];
/** states of a previous generation that let an explicit regenerate claim the next one (3A: never over an unsettled one) */
const REGENERATE_SETTLED_STATES: ReadonlyArray<string> = TERMINAL;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CODE_RE = /^[A-Z][A-Z0-9_]{0,63}$/;

export function sha256Hex(s: string): string { return createHash('sha256').update(s, 'utf8').digest('hex'); }
export function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(v));
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
}
function isObj(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v); }
function str(v: unknown): string { return typeof v === 'string' ? v : ''; }
/** a job state read from a row / record, or ROW_INVALID (definite); replaces the former `as JobState` casts */
function stateOf(v: unknown, kind: string, field: string): JobState {
  const st = STATES.find((x) => x === v);
  if (st === undefined) throw new RowValidationError('ROW_INVALID', kind, 0, field, 'job state', v);
  return st;
}
// ---- column validators for the scalar answers of this store's statements (B R4): a missing column or a wrong type is
//      ROW_INVALID (RowValidationError, definite) instead of an unchecked generic.
function cell(v: unknown, kind: string, i: number, k: string): unknown {
  if (!isObj(v)) throw new RowValidationError('ROW_INVALID', kind, i, '(row)', 'object', v);
  if (!Object.prototype.hasOwnProperty.call(v, k)) throw new RowValidationError('ROW_INVALID', kind, i, k, 'column present', undefined);
  return v[k];
}
function intOf(x: unknown): number { const n = typeof x === 'number' ? x : typeof x === 'string' && /^-?[0-9]+$/.test(x) ? Number(x) : NaN; return Number.isSafeInteger(n) ? n : NaN; }
const colText = (kind: string, k: string): RowCheck<string> => (v, i) => { const x = cell(v, kind, i, k); if (typeof x !== 'string') throw new RowValidationError('ROW_INVALID', kind, i, k, 'text', x); return x; };
const colTextN = (kind: string, k: string): RowCheck<string | null> => (v, i) => { const x = cell(v, kind, i, k); if (x !== null && typeof x !== 'string') throw new RowValidationError('ROW_INVALID', kind, i, k, 'text or null', x); return x; };
const colInt = (kind: string, k: string): RowCheck<number> => (v, i) => { const x = cell(v, kind, i, k); const n = intOf(x); if (Number.isNaN(n)) throw new RowValidationError('ROW_INVALID', kind, i, k, 'integer', x); return n; };
const colIntN = (kind: string, k: string): RowCheck<number | null> => (v, i) => { const x = cell(v, kind, i, k); if (x === null) return null; const n = intOf(x); if (Number.isNaN(n)) throw new RowValidationError('ROW_INVALID', kind, i, k, 'integer or null', x); return n; };
const colBool = (kind: string, k: string): RowCheck<boolean> => (v, i) => { const x = cell(v, kind, i, k); if (typeof x !== 'boolean') throw new RowValidationError('ROW_INVALID', kind, i, k, 'boolean', x); return x; };
const K_JOB = 'jobs.po_document_job', K_RCPT = 'outbox.command_receipts', K_CLAIM = 'jobs.po_document_content_claim', K_REGEN = 'jobs.po_document_regenerate_command';
function num(v: unknown): number { const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN; return Number.isFinite(n) ? n : 0; }
function ms(v: unknown): number { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; }

// JobRow / AttemptRow / HistoryRow: B's validated row types (row_validate.ts).

export interface StoreOptions {
  provider: SessionProvider;
  /** opens an independent session (observer for the kill_session fault, J6 owner reads) */
  openObserver?: () => Promise<PgSession>;
  log?: (line: string) => void;
  /** NEGATIVE CONTROL ONLY (scenario S13): skip the J6 content claim to show the tests detect a second render */
  testOnlyDisableContentClaim?: boolean;
  /** how long a failed gate COMMIT's xid may stay 'in progress' before it is UNRESOLVED (default 10000 ms) */
  gateStatusWaitMs?: number;
  /** TEST ONLY (round g, A2): arms the gate COMMIT fault seam (`gate.faults`). Unless this is exactly `true`,
   *  `gate.faults` is a FROZEN empty array (a push throws TypeError) and the gate never consults any fault. No non-test
   *  source sets it (proven by the static scan in persist/tests/gate_commit_matrix_scenarios.ts GM00). */
  testOnlyGateFaults?: boolean;
}

export interface PgJobStore {
  readonly registry: RegistryAdapter & { readonly puts: PutLogEntry[]; faults: PutFault[] };
  readonly lease: LeaseAdapter & { readonly log: LeaseLogEntry[] };
  readonly clock: ClockAdapter;
  readonly provider: SessionProvider;
  /** the last J6 claim conflict seen by put() for a request (process memory; recomputed on retry) */
  j6Conflict(requestId: string): J6Conflict | null;
  /** register an explicit regeneration command (jobs.po_document_regenerate_command, 0009). created = this call inserted
   *  the row (false: the identical row already existed). */
  registerRegenerate(commandRef: string, requestId: string, purchaseOrderId: string, actorClaim: string | null): Promise<{ ok: true; created: boolean } | { ok: false; reason: string }>;
  /** P2-SVC-ATOMIC-GATE: request binding + PO scope in one transaction (persist 0016). Used by service.ts only. */
  readonly gate: RequestGate;
  /** P2-SVC-ATOMIC-GATE (round d): internal per-call effect journal (persist 0018). Used by service.ts only; no public read. */
  readonly effects: EffectJournal;
  /** Owner 2A (round e): is the owner of a J6 content claim a VERIFIABLY successful artifact? One read, nothing written. */
  readonly reuse: ReuseVerifier;
  /** Owner 3A (round e): append-only audit of every manual-resolution attempt (audit.audit_log, 0008). Never a decision. */
  readonly manualResolution: ManualResolutionAudit;
  /** round f: append-only audit of every gate COMMIT failure and its resolution (audit.audit_log, 0008). Never a decision. */
  readonly gateCommitAudit: GateCommitAudit;
}

/**
 * Evidence that a J6 claim owner is a verifiably successful artifact (Owner 2A). Read in ONE statement (one snapshot):
 * the owner job row, its binding, its command receipt, its claim row and its local artifact index row.
 */
export interface ReuseEvidenceRow {
  readonly found: boolean; readonly state: string; readonly purchase_order_id: string; readonly digest: string | null;
  readonly render_key: string | null; readonly receipt: Json; readonly artifact: Json; readonly request_sha256: string;
  readonly bound_po: string | null; readonly rc_class: string | null; readonly rc_intent: string | null; readonly rc_writes: number | null;
  readonly rc_id: string | null; readonly indexed_artifact: string | null; readonly claim_rows: number;
}
export type ReuseVerdict =
  | { readonly ok: true; readonly owner_request_id: string; readonly document_id: string; readonly file_name: string; readonly render_digest: string; readonly receipt_id: string }
  | { readonly ok: false; readonly cause: string };
export interface ReuseVerifier {
  /** verdict for reusing ownerRequestId's artifact for PO `po` and content digest `digestHex` (64 hex) */
  verify(ownerRequestId: string, po: string, digestHex: string): Promise<ReuseVerdict>;
}
const LOCAL_ADAPTER = 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE';
/**
 * PURE decision over one evidence row (exported for unit / mutation tests). Every check must pass; the first failing
 * one is the cause. Content fingerprint = the claim's PO + render digest; settled success = job DONE with a DONE,
 * terminal receipt of the same digest and a document, a COMMITTED command receipt with one business write whose intent
 * is this job's request; the artifact = the local index row of the job's render key with the same document id.
 */
export function reuseVerdict(ownerRequestId: string, po: string, digestHex: string, r: ReuseEvidenceRow | null): ReuseVerdict {
  const no = (cause: string): ReuseVerdict => ({ ok: false, cause });
  if (!ID_RE.test(ownerRequestId)) return no('OWNER_REQUEST_ID_INVALID');
  if (!/^[0-9a-f]{64}$/.test(digestHex)) return no('CONTENT_DIGEST_INVALID');
  if (!r || !r.found) return no('OWNER_MISSING');
  if (r.state !== 'DONE') return no('OWNER_NOT_DONE');
  if (r.purchase_order_id !== po) return no('OWNER_OTHER_PO');
  if (r.bound_po !== null && r.bound_po !== po) return no('OWNER_BOUND_TO_OTHER_PO');
  if (r.digest !== digestHex) return no('OWNER_CONTENT_DIGEST_MISMATCH');
  if (r.claim_rows !== 1) return no('OWNER_CLAIM_MISSING');
  const rc = isObj(r.receipt) ? r.receipt : null;
  if (!rc) return no('OWNER_RECEIPT_MISSING');
  if (rc['state'] !== 'DONE' || rc['terminal'] !== true) return no('OWNER_RECEIPT_NOT_SETTLED_SUCCESS');
  if (rc['request_id'] !== ownerRequestId || String(rc['purchase_order_id']) !== po) return no('OWNER_RECEIPT_OTHER_REQUEST');
  if (rc['render_digest'] !== 'sha256:' + digestHex) return no('OWNER_RECEIPT_DIGEST_MISMATCH');
  const doc = rc['document_id'];
  if (typeof doc !== 'string' || doc === '') return no('OWNER_RECEIPT_NO_DOCUMENT');
  const art = isObj(r.artifact) ? r.artifact : null;
  if (!art || art['document_id'] !== doc) return no('OWNER_ARTIFACT_MISMATCH');
  if (r.rc_class !== 'COMMITTED' || r.rc_writes !== 1 || r.rc_id === null) return no('COMMAND_RECEIPT_NOT_SETTLED_SUCCESS');
  if (r.rc_intent !== r.request_sha256) return no('COMMAND_RECEIPT_INTENT_MISMATCH');
  if (art['adapter'] === LOCAL_ADAPTER && r.indexed_artifact !== doc) return no('ARTIFACT_INDEX_MISSING');
  const fn = rc['file_name'];
  return { ok: true, owner_request_id: ownerRequestId, document_id: doc, file_name: typeof fn === 'string' ? fn : '', render_digest: 'sha256:' + digestHex, receipt_id: r.rc_id };
}

/** one manual-resolution attempt as audited (actor_id is the authenticated claim, or null before authentication) */
export interface ManualResolutionAuditEntry {
  readonly request_id: string | null; readonly actor_id: string | null; readonly stage: string; readonly cause: string;
  readonly decision_requested: string; readonly answered: 'DENY' | 'REFUSED_OWNER_PENDING';
}
export interface ManualResolutionAudit {
  /** append one audit.audit_log row; returns its audit_id */
  record(e: ManualResolutionAuditEntry): Promise<number>;
}

/** what is persisted for one request_id at one moment (each read in ONE statement); null fields: no job row */
export interface EffectSnapshot {
  readonly job_state: string | null; readonly job_version: number | null; readonly attempts: number;
  readonly outbox_events: number; readonly artifact_index: number; readonly regenerate_commands: number; readonly bound: boolean;
}
export type EffectBinding = 'CREATED' | 'EXISTING';
export type EffectRegenerate = 'NOT_APPLICABLE' | 'NOT_REACHED' | 'CREATED' | 'EXISTING_SAME' | 'REFUSED' | 'UNKNOWN';
export type EffectMachine = 'NOT_CALLED' | 'RETURNED' | 'THREW';
export type EffectDisclosure = 'DISCLOSED' | 'WITHHELD_DENY' | 'OUTCOME_UNKNOWN';
/** one row of jobs.po_service_call_effect (0018): the TRUE outcome of one writing call that passed the gate */
export interface CallEffectRecord {
  readonly op: 'GENERATE' | 'REGENERATE'; readonly request_id: string; readonly purchase_order_id: string;
  readonly actor_id_claim: string; readonly worker_id: string; readonly binding: EffectBinding; readonly regenerate_command: EffectRegenerate;
  readonly machine: EffectMachine; readonly before: EffectSnapshot | null; readonly after: EffectSnapshot | null;
  readonly disclosure: EffectDisclosure; readonly public_reason: string; readonly internal_cause: string;
}
export interface EffectJournal {
  /** persisted state of one request_id (job row, attempts, outbox event, local artifact index, regenerate command, binding) */
  snapshot(requestId: string): Promise<EffectSnapshot>;
  /** append one effect row; returns its effect_id */
  record(r: CallEffectRecord): Promise<number>;
  /** round i (E1): the highest effect_id already journaled for this request_id (0: none). Read BEFORE record(), so a
   *  later re-check can tell this call's row from older rows of the same request. Optional for custom adapters. */
  mark?(requestId: string): Promise<number>;
  /** round i (E1): the RE-CHECK. Every journal row of this request_id with effect_id > afterEffectId, read on an
   *  INDEPENDENT session when the store has one (a write still hanging on the main session cannot hold it). Read only;
   *  never inserts, never retries the write. Optional for custom adapters. */
  lookup?(requestId: string, afterEffectId: number): Promise<ReadonlyArray<CallEffectRow>>;
}
/** round i (E1): one journal row as the re-check reads it (the content columns record() writes, plus effect_id) */
export interface CallEffectRow {
  readonly effect_id: number; readonly op: string; readonly purchase_order_id: string; readonly actor_id_claim: string | null;
  readonly worker_id: string; readonly binding: string; readonly regenerate_command: string; readonly machine: string;
  readonly disclosure: string; readonly public_reason: string; readonly internal_cause: string;
}

/** core.purchase_orders scope of one PO (found = false: no such row; company / warehouse are raw text or NULL) */
export interface PoScopeRow { readonly found: boolean; readonly company: string | null; readonly warehouse_id: string | null; readonly version: number; }
/** statements available INSIDE the gate transaction */
export interface GateTxn {
  /** the PO's scope, row share-locked (FOR SHARE) until the gate transaction ends: no CAS can change it meanwhile */
  scopeForShare(po: string): Promise<PoScopeRow>;
  /** the PO a request_id is bound to (jobs.po_request_binding), or null when it is free */
  boundPo(requestId: string): Promise<string | null>;
  /** compare-or-refuse: binds a free request_id to `po` and returns the PO the id is bound to (this one, or the one
   *  bound earlier - the caller compares). Waits for a concurrent uncommitted bind of the same id (unique key). */
  bind(requestId: string, po: string, actorClaim: string): Promise<string>;
  /** true when the binding row of requestId was inserted by THIS transaction (its xmin is this transaction's xid;
   *  pg_current_xact_id_if_assigned, so a transaction that wrote nothing gets false without being assigned an xid) */
  bindingCreatedHere(requestId: string): Promise<boolean>;
}
export interface RequestGate {
  /** ONE READ COMMITTED transaction on this store's session: BEGIN -> fn -> COMMIT if fn answers commit: true, else
   *  ROLLBACK. Any error inside rolls back and is re-thrown. A COMMIT whose answer is not a plain success is
   *  GateCommitError (code GATE_COMMIT_FAILED) carrying fn's value and the RESOLVED outcome of that transaction
   *  (pg_xact_status of its own xid, read again after the failure; see GateCommitResolution). `label` (the request id)
   *  is used only to match test-only faults. */
  run<T>(fn: (t: GateTxn) => Promise<{ readonly commit: boolean; readonly value: T }>, label?: string): Promise<T>;
  /** plain scope read (no lock, own statement snapshot): the service's after-machine re-check */
  scope(po: string): Promise<PoScopeRow>;
  /** TEST-ONLY fault seam of the gate COMMIT (round 2026-12-18 f). Frozen and empty unless the store was created with
   *  `testOnlyGateFaults: true` (round g); then empty until a test pushes a fault. */
  readonly faults: GateCommitFault[];
  /** true only when the store was created with `testOnlyGateFaults: true` */
  readonly faultSeamArmed: boolean;
}

// ---- P2-GATE-COMMIT (agent E, round 2026-12-18 f): what a failed gate COMMIT really did ---------------------------
/**
 * The outcome of a gate transaction whose COMMIT did not answer success, resolved AFTER the failure from the server's
 * own commit log (pg_xact_status of the transaction's xid8, captured inside the transaction just before COMMIT):
 *   COMMITTED   the transaction committed (its answer was lost / the session died after the commit)
 *   ABORTED     the transaction did not commit (COMMIT refused, or the session died before the commit): nothing of it
 *               persists
 *   NO_WRITE    the transaction never got an xid: it wrote nothing and locked nothing, there was nothing to lose
 *   UNRESOLVED  the status could not be read, or stayed 'in progress' past the wait bound: genuinely unknown
 */
export type GateCommitResolution = 'COMMITTED' | 'ABORTED' | 'NO_WRITE' | 'UNRESOLVED';
export const GATE_COMMIT_RESOLUTIONS: ReadonlyArray<GateCommitResolution> = Object.freeze(['COMMITTED', 'ABORTED', 'NO_WRITE', 'UNRESOLVED'] as const);
/** a gate COMMIT that did not answer success; definite (no effect) only for ABORTED / NO_WRITE */
export class GateCommitError extends PersistError {
  readonly resolution: GateCommitResolution;
  /** what fn answered (the gate's decision); the service decides from it and the resolution */
  readonly value: unknown;
  readonly xid: string | null;
  readonly commit_error: string;
  constructor(resolution: GateCommitResolution, value: unknown, xid: string | null, commitError: string) {
    super('GATE_COMMIT_FAILED', resolution === 'ABORTED' || resolution === 'NO_WRITE', resolution + ' ' + commitError.slice(0, 200), { resolution, xid });
    this.resolution = resolution; this.value = value; this.xid = xid; this.commit_error = commitError.slice(0, 200);
  }
}
/**
 * TEST-ONLY gate COMMIT faults (never set outside tests):
 *   ack_lost                   COMMIT runs and succeeds, then its answer is dropped (the response is lost after commit)
 *   kill_before_commit         the psql session is killed before COMMIT is sent (the server rolls the transaction back)
 *   kill_during_commit         COMMIT is written to the session and the session is killed at once (either outcome)
 *   kill_after_commit_visible  COMMIT is sent; once another session sees the xid committed, this session is killed
 *   hook_during_commit         (round g) COMMIT is written to the session, then `during` is awaited while the COMMIT is
 *                              pending; the test decides, deterministically, what happens to the in-flight COMMIT
 *                              (e.g. a deferred trigger blocked on a test advisory lock, then pg_terminate_backend, or
 *                              killClient() followed by releasing the lock). The session is killed after `during`.
 * status 'UNAVAILABLE' additionally makes the post-failure status read fail (resolution UNRESOLVED).
 * A COMMIT the SERVER refuses (e.g. a deferred constraint) needs no fault: tests create that condition in the database.
 * Every fault is inert unless the store was created with `testOnlyGateFaults: true` (round g).
 */
export type GateCommitFaultMode = 'ack_lost' | 'kill_before_commit' | 'kill_during_commit' | 'kill_after_commit_visible' | 'hook_during_commit';
/** what a hook_during_commit fault receives: the gate transaction's xid and a way to kill the CLIENT side only */
export interface GateCommitDuringCtl { readonly xid: string | null; killClient(): void; }
export interface GateCommitFault {
  readonly match: (label: string) => boolean;
  times: number;
  readonly mode: GateCommitFaultMode;
  readonly status?: 'UNAVAILABLE';
  /** hook_during_commit only: awaited while the COMMIT is in flight */
  readonly during?: (ctl: GateCommitDuringCtl) => Promise<void>;
}
/** one audited gate COMMIT failure (audit.audit_log, decision_code GATE_COMMIT_AUDIT_CODE; internal only) */
export interface GateCommitAuditEntry {
  readonly op: string; readonly request_id: string; readonly purchase_order_id: string; readonly actor_id: string;
  readonly resolution: GateCommitResolution; readonly binding_intent: string; readonly xid: string | null; readonly commit_error: string;
  /** what the service did / answered: PROCEEDED (the gate's grant stands), PROVEN_NOT_EXECUTED, OUTCOME_UNKNOWN, DENY */
  readonly answered: string;
}
export const GATE_COMMIT_AUDIT_CODE = 'PO_SERVICE_GATE_COMMIT_FAILED';
// ---- round h (lane E, B3): the 32-bit xid of a 64-bit xid8 ----------------------------------------------------------
/**
 * SQL text of the 32-bit transaction id (as text) of the xid8 SQL expression `xid8Expr`: xid8 = epoch * 2^32 + xid32,
 * so xid32 = xid8 mod 2^32. A row's xmin is the 32-bit xid; pg_current_xact_id[_if_assigned]() is the 64-bit xid8. On a
 * fresh cluster the epoch is 0 and both print alike, so a missing modulo is invisible there (round g mutant B3 survived).
 * The value goes through numeric, which is exact for every uint64 (bigint would overflow at >= 2^63). Exported only so
 * that its EXACT text is unit-tested on the real engine with literal epoch > 0 values (gate_commit_matrix GM17).
 */
export function xid8ToXid32TextSql(xid8Expr: string): string { return '(' + xid8Expr + '::text::numeric % 4294967296)::text'; }
/** bindingCreatedHere's predicate: the 32-bit xmin text equals the xid32 of the xid8; no xid8 (NULL) -> false */
export function createdHereSql(xminExpr: string, xid8Expr: string): string { return 'coalesce(' + xminExpr + '::text = ' + xid8ToXid32TextSql(xid8Expr) + ', false)'; }
export interface GateCommitAudit { record(e: GateCommitAuditEntry): Promise<number>; }
const K_PO = 'core.purchase_orders', K_BIND = 'jobs.po_request_binding';
const scopeRowCheck: RowCheck<{ company: string | null; warehouse_id: string | null; version: number }> = (v, i) => ({
  company: colTextN(K_PO, 'company')(v, i), warehouse_id: colTextN(K_PO, 'warehouse_id')(v, i), version: colInt(K_PO, 'sys_row_version')(v, i)
});
const SCOPE_SQL = (po: string, lock: boolean): string =>
  'SELECT company, warehouse_id, sys_row_version FROM core.purchase_orders WHERE purchase_order_id = ' + lit(po) + (lock ? ' FOR SHARE' : '');
function scopeOf(rows: Array<{ company: string | null; warehouse_id: string | null; version: number }>): PoScopeRow {
  const r = rows[0];
  return r ? { found: true, company: r.company, warehouse_id: r.warehouse_id, version: r.version } : { found: false, company: null, warehouse_id: null, version: 0 };
}
export interface PutLogEntry { request_id: string; state: string; expect_version: number; fence: number; result: string; code?: string; definite?: boolean; }
export interface LeaseLogEntry { op: 'acquire' | 'release'; key: string; owner?: string; ok: boolean; token?: number; took_over?: string | null; }

/** contract V2: the stored attempt IS the job's attempt (no translation). Refuses an attempt whose outcome and
 *  closed_at disagree, or an open attempt without a valid phase (definite: nothing was written). */
function attemptToDb(a: JobAttempt): { open: boolean; outcome: string; phase: AttemptPhase | null } {
  const open = isOpenAttempt(a);
  const closedMark = a.closed_at !== undefined && a.closed_at !== null;
  if (!open && (a.outcome === 'OPEN' || !closedMark)) throw new PersistError('REGISTRY_RECORD_INVALID', true, 'attempt #' + a.attempt_no + ' outcome ' + String(a.outcome) + ' closed_at ' + String(a.closed_at));
  if (open && !isAttemptPhase(a.phase)) throw new PersistError('REGISTRY_RECORD_INVALID', true, 'open attempt #' + a.attempt_no + ' without a valid phase');
  return { open, outcome: a.outcome, phase: isAttemptPhase(a.phase) ? a.phase : null };
}
/** receipt class: a REUSE_EXISTING answer is a completed command (an existing document returned, 0 business writes). */
function outcomeClass(state: JobState, reason: string): string {
  if (state === 'DONE') return 'COMMITTED';
  if (state === 'REFUSED') return reason === REUSE_REASON ? 'COMMITTED' : 'REFUSED_VALIDATION';
  return 'UNKNOWN';
}
/** V1 rows (before 0010): an open attempt's phase is derived from its V1 detail JSON (0010 legacy rule). */
function legacyPhase(detail: Record<string, unknown>): AttemptPhase {
  const o = detail['outcome'];
  return o === 'RENDER_PENDING' || o === 'RENDER_OUTCOME_UNKNOWN' ? o : 'RESERVED';
}
function digestHex(d: string): string | null {
  if (!d) return null;
  const m = /^sha256:([0-9a-f]{64})$/.exec(d);
  if (!m || !m[1]) throw new PersistError('REGISTRY_RECORD_INVALID', true, 'pinned_render_digest');
  return m[1];
}

/** Validated read: rowsAs when the connection offers it, otherwise rows + the same check (identical result). */
async function readChecked<R>(c: { rows<X>(sql: string): Promise<X[]>; rowsAs?<X>(sql: string, check: RowCheck<X>): Promise<X[]> }, sql: string, check: RowCheck<R>): Promise<R[]> {
  if (c.rowsAs) return c.rowsAs(sql, check);
  const raw = await c.rows<unknown>(sql);
  return raw.map((v, i) => check(v, i));
}
function artifactOf(v: Json, field: string): Artifact | null {
  const a = checkArtifact(v, field, 0);
  return a ? { ...a.extra, document_id: a.document_id, render_key: a.render_key, file_name: a.file_name } : null;
}
/** job.receipt JSON -> JobReceipt, or ROW_INVALID (definite). Extra keys are kept (V2 additions, adapter fields). */
export function receiptOf(v: Json): JobReceipt | null {
  if (v === null) return null;
  const K = 'jobs.po_document_job.receipt';
  if (!isObj(v)) throw new RowValidationError('ROW_INVALID', K, 0, 'receipt', 'object or null', v);
  const o: Record<string, unknown> = v;
  const s = (k: string): string => { const x = o[k]; if (typeof x !== 'string') throw new RowValidationError('ROW_INVALID', K, 0, k, 'string', x); return x; };
  const n = (k: string): number => { const x = o[k]; if (typeof x !== 'number' || !Number.isFinite(x)) throw new RowValidationError('ROW_INVALID', K, 0, k, 'number', x); return x; };
  const b = (k: string): boolean => { const x = o[k]; if (typeof x !== 'boolean') throw new RowValidationError('ROW_INVALID', K, 0, k, 'boolean', x); return x; };
  const st = STATES.find((x) => x === o['state']);
  if (st === undefined) throw new RowValidationError('ROW_INVALID', K, 0, 'state', 'job state', o['state']);
  const po = o['purchase_order_id'];
  if (!(typeof po === 'string' || (typeof po === 'number' && Number.isFinite(po)))) throw new RowValidationError('ROW_INVALID', K, 0, 'purchase_order_id', 'string or number', po);
  return {
    ...o, request_id: s('request_id'), command: s('command'), purchase_order_id: po, state: st, terminal: b('terminal'), reason: s('reason'),
    request_fingerprint: s('request_fingerprint'), request_digest: s('request_digest'), source_checksum: s('source_checksum'), render_digest: s('render_digest'),
    document_id: s('document_id'), file_name: s('file_name'), render_key: s('render_key'), attempt_count: n('attempt_count'), version: n('version'),
    needs_decision: b('needs_decision')
  };
}

/** One attempt row -> the contract attempt. The DB columns decide outcome / phase / open-ness; the detail JSON supplies
 *  the job's other attempt fields. Used by the reader AND by the writer's "did the job change this attempt" check, so a
 *  row the job did not change is never re-written (a closed legacy row is not touched). */
export function attemptFromRow(a: AttemptRow): JobAttempt {
  const d: Record<string, unknown> = isObj(a.detail) ? a.detail : {};
  const open = a.closed_at === null;
  const dbPhase = a.phase ?? null;
  const derived = !isAttemptPhase(dbPhase) && !isAttemptPhase(d['phase']);
  const phase: AttemptPhase = isAttemptPhase(dbPhase) ? dbPhase : isAttemptPhase(d['phase']) ? d['phase'] : legacyPhase(d);
  const base: JobAttempt = {
    attempt_no: a.attempt_no, worker_id: a.worker_id, actor_id: a.actor_id_claim ?? '', fence: num(a.fence_token), started_at: ms(a.opened_at),
    lease_expires_at: 0, took_over: null, outcome: a.outcome, phase, render_key: '', source_checksum: '', error: ''
  };
  const out: JobAttempt = Object.assign(base, d, { attempt_no: a.attempt_no, worker_id: a.worker_id, outcome: a.outcome, phase });
  if (open) { delete out.closed_at; delete out.closed_by; }
  else if (typeof out.closed_at !== 'number') out.closed_at = ms(a.closed_at);
  if (derived) out['phase_source'] = 'LEGACY_DETAIL';
  return out;
}

export function rowToRecord(j: JobRow, attempts: AttemptRow[], history: HistoryRow[]): JobRecord {
  const po: string | number = j.purchase_order_id_kind === 'number' ? Number(j.purchase_order_id) : j.purchase_order_id;
  const atts: JobAttempt[] = attempts.map(attemptFromRow);
  const hist: JobHistoryEntry[] = history.map((h) => ({
    from: h.from_state, to: stateOf(h.to_state, 'jobs.po_document_job_history', 'to_state'), at: ms(h.at), fence: num(h.fence_token), worker_id: h.worker_id ?? '',
    attempt_no: h.attempt_no ?? 0, reason: h.reason ?? ''
  }));
  const rec: JobRecord = {
    format: 'PO_JOB_RECORD_V1', request_id: j.request_id, command: j.command, purchase_order_id: po,
    request_fingerprint: j.request_label ?? '', request_digest: 'sha256:' + j.request_sha256, request_canonical: j.request_canonical,
    state: stateOf(j.state, K_JOB, 'state'), reason: j.reason ?? '', version: num(j.version), fence: num(j.fence_token),
    pinned_source_checksum: j.legacy_source_checksum ?? '', pinned_render_digest: j.source_digest_sha256 ? 'sha256:' + j.source_digest_sha256 : '',
    render_key: j.render_key ?? '', file_name: j.file_name ?? '', artifact: artifactOf(j.artifact, 'artifact'),
    orphan_artifact: artifactOf(j.orphan_artifact, 'orphan_artifact'), receipt: receiptOf(j.receipt),
    attempts: atts, history: hist,
    // contract V2 fields; NULL (legacy / none) -> '' ; a pinned digest without a stored format reads as V1 (0010 rule)
    contract_version: j.contract_version ?? '', render_input_format: j.source_digest_sha256 ? (j.source_digest_format ?? RENDER_INPUT_FORMAT_V1) : '',
    source_version: j.source_version ?? '', template_key: j.template_key ?? '', template_version: j.template_version ?? ''
  };
  if (j.last_write_id) rec.last_write_id = j.last_write_id;
  return rec;
}

export const READ_RECORD_SQL = (requestId: string): string =>
  'SELECT to_jsonb(j) AS job,' +
  ' (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.attempt_no), \'[]\'::jsonb) FROM jobs.po_document_attempt a WHERE a.request_id = j.request_id) AS attempts,' +
  ' (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.history_id), \'[]\'::jsonb) FROM jobs.po_document_job_history h WHERE h.request_id = j.request_id) AS history' +
  ' FROM jobs.po_document_job j WHERE j.request_id = ' + lit(requestId);

export async function readRecord(c: { rows<R>(sql: string): Promise<R[]>; rowsAs?<R>(sql: string, check: RowCheck<R>): Promise<R[]> }, requestId: string): Promise<JobRecord | null> {
  const r = await readChecked(c, READ_RECORD_SQL(requestId), checkRecordRow);
  const x = r[0];
  return x ? rowToRecord(x.job, x.attempts, x.history) : null;
}

export function createPgJobStore(o: StoreOptions): PgJobStore {
  const P = o.provider;
  const log = o.log ?? ((): void => undefined);
  const puts: PutLogEntry[] = [];
  const leaseLog: LeaseLogEntry[] = [];
  const faults: PutFault[] = [];
  const j6 = new Map<string, J6Conflict>();

  function takeFault(point: PutFault['point'], id: string, rec: JobRecord): PutFault | null {
    for (const f of faults) if (f.point === point && f.times > 0 && f.match(id, rec)) { f.times--; return f; }
    return null;
  }
  async function applyFault(f: PutFault | null, c: RawConn): Promise<void> {
    if (!f) return;
    if (f.mode === 'throw') throw new PersistError('INJECTED_FAULT_IN_TRANSACTION', true, f.point);
    if (f.mode === 'sql' && f.sql) {
      // a statement that must change exactly one row (e.g. a core CAS on sys_row_version); 0 rows = core write failed
      const r = await c.rows<unknown>(f.sql);
      if (r.length !== 1) throw new PersistError('CORE_WRITE_FAILED', true, 'injected core statement changed ' + r.length + ' rows');
    }
  }

  async function writeTxn(c: RawConn, id: string, rec: JobRecord, expect: number, fence: number): Promise<void> {
    const state = stateOf(rec.state, 'registry.record', 'state');
    const terminal = TERMINAL.indexOf(state) >= 0;
    const po = String(rec.purchase_order_id);
    const canonHash = sha256Hex(rec.request_canonical);
    const la = rec.attempts.length ? rec.attempts[rec.attempts.length - 1] : undefined;
    const lh = rec.history.length ? rec.history[rec.history.length - 1] : undefined;
    const worker = (lh && lh.worker_id) || str(rec.last_write_id).split('#')[0] || null;
    const digest = digestHex(rec.pinned_render_digest);
    const fmtPinned = pinnedRenderInputFormat(rec);
    if (fmtPinned === 'UNKNOWN_FORMAT') throw new PersistError('REGISTRY_RECORD_INVALID', true, 'render_input_format ' + String(rec.render_input_format));
    const attemptRows = rec.attempts.map((a) => ({ a, m: attemptToDb(a) })); // validates every attempt before BEGIN
    await c.exec('BEGIN');
    // 1. receipt + outbox (terminal) BEFORE the core write
    let receiptId: string | null = null;
    if (terminal) {
      const ins = await readChecked(c,
        'INSERT INTO outbox.command_receipts (command_type, idempotency_key, intent_hash, outcome_class, entity_type, entity_id, version_after, business_writes, result) VALUES (' +
        [lit(COMMAND), lit(id), lit(canonHash), lit(outcomeClass(state, rec.reason)), lit('purchase_order'), lit(po), lit(expect + 1), lit(state === 'DONE' ? 1 : 0), jsonLit(rec.receipt)].join(', ') +
        ') ON CONFLICT (command_type, actor_id, idempotency_key) DO NOTHING RETURNING receipt_id'   /* round m MB 0035: the idempotency key is per actor (this writer stores no actor: NULL, NULLS NOT DISTINCT) */, colText(K_RCPT, 'receipt_id'));
      if (ins[0] !== undefined) receiptId = ins[0];
      else {
        const ex = await readChecked(c, 'SELECT intent_hash FROM outbox.command_receipts WHERE command_type = ' + lit(COMMAND) + ' AND idempotency_key = ' + lit(id), colText(K_RCPT, 'intent_hash'));
        throw new PersistError(ex[0] !== undefined && ex[0] !== canonHash ? 'IDEMPOTENCY_KEY_CONFLICT' : 'RECEIPT_ALREADY_SETTLED', true, id);
      }
      if (state === 'DONE') {
        const art: Record<string, unknown> = isObj(rec.artifact) ? rec.artifact : {};
        await c.rows('INSERT INTO outbox.outbox_events (event_type, aggregate_type, aggregate_id, dedupe_key, command_receipt_id, payload) VALUES (' +
          [lit('PO_DOCUMENT_GENERATED'), lit('purchase_order'), lit(po), lit('PO_DOCUMENT_GENERATED:' + id), lit(receiptId) + '::uuid',
            jsonLit({ request_id: id, purchase_order_id: po, document_id: str(art['document_id']), render_key: rec.render_key, render_digest: rec.pinned_render_digest, adapter: str(art['adapter']) || 'UNSPECIFIED',
              contract_version: rec.contract_version || null, render_input_format: fmtPinned || null, source_version: rec.source_version || null,
              template_key: rec.template_key || null, template_version: rec.template_version || null })].join(', ') +
          ') RETURNING event_id');
      }
    }
    await applyFault(takeFault('after_outbox_before_core', id, rec), c);
    // 1b. B R3: the write that SETS the source_version pin (RENDER_PENDING, row has none yet) verifies the source
    //     inside this transaction; drift => SOURCE_VERSION_DRIFT (definite) and the caller rolls everything back.
    if (state === 'RENDER_PENDING' && rec.source_version) {
      const cur: Array<string | null> = expect === 0 ? [] : await readChecked(c, 'SELECT source_version FROM jobs.po_document_job WHERE request_id = ' + lit(id), colTextN(K_JOB, 'source_version'));
      if (cur.length === 0 || cur[0] === null) await verifySourceVersion(c, rec.purchase_order_id, rec.source_version);
    }
    // 2. core write: insert or CAS update (C's trigger: lease token = fence, transition table, pins, terminal)
    const common = {
      reason: lit(rec.reason), fence: lit(fence), last_write_id: lit(rec.last_write_id ?? null), worker: lit(worker),
      attempt: lit(la ? la.attempt_no : null), legacy: lit(rec.pinned_source_checksum || null), digest: lit(digest),
      fmt: lit(digest && fmtPinned ? fmtPinned : null), render_key: lit(rec.render_key || null), file_name: lit(rec.file_name || null),
      artifact: jsonLit(rec.artifact), orphan: jsonLit(rec.orphan_artifact), receipt: jsonLit(rec.receipt),
      srcver: lit(rec.source_version || null), tkey: lit(rec.template_key || null), tver: lit(rec.template_version || null)
    };
    if (expect === 0) {
      await c.rows('INSERT INTO jobs.po_document_job (request_id, command, purchase_order_id, purchase_order_id_kind, state, reason, version, fence_token, request_canonical,' +
        ' request_label, legacy_source_checksum, source_digest_sha256, source_digest_format, render_key, file_name, artifact, orphan_artifact, receipt, last_write_id, last_worker_id, current_attempt_no,' +
        ' contract_version, source_version, template_key, template_version) VALUES (' +
        [lit(id), lit(rec.command), lit(po), lit(typeof rec.purchase_order_id === 'number' ? 'number' : 'string'), lit(state), common.reason, '1', common.fence,
          lit(rec.request_canonical), lit(rec.request_fingerprint || null), common.legacy, common.digest, common.fmt, common.render_key, common.file_name,
          common.artifact, common.orphan, common.receipt, common.last_write_id, common.worker, common.attempt,
          lit(rec.contract_version || null), common.srcver, common.tkey, common.tver].join(', ') + ') RETURNING version');
    } else {
      const r = await readChecked(c, 'UPDATE jobs.po_document_job SET state = ' + lit(state) + ', reason = ' + common.reason +
        ', version = version + 1, fence_token = ' + common.fence + ', last_write_id = ' + common.last_write_id + ', last_worker_id = ' + common.worker +
        ', current_attempt_no = ' + common.attempt + ', legacy_source_checksum = coalesce(' + common.legacy + ', legacy_source_checksum)' +
        ', source_digest_sha256 = coalesce(' + common.digest + ', source_digest_sha256), source_digest_format = coalesce(' + common.fmt + ', source_digest_format)' +
        ', render_key = coalesce(' + common.render_key + ', render_key), file_name = ' + common.file_name + ', artifact = ' + common.artifact +
        ', source_version = coalesce(' + common.srcver + ', source_version), template_key = coalesce(' + common.tkey + ', template_key)' +
        ', template_version = coalesce(' + common.tver + ', template_version)' +
        ', orphan_artifact = ' + common.orphan + ', receipt = ' + common.receipt + ', updated_at = now()' +
        ' WHERE request_id = ' + lit(id) + ' AND version = ' + lit(expect) + ' RETURNING version', colInt(K_JOB, 'version'));
      if (r.length !== 1) {
        const cur = await readChecked(c, 'SELECT version FROM jobs.po_document_job WHERE request_id = ' + lit(id), colInt(K_JOB, 'version'));
        throw new PersistError('REGISTRY_VERSION_CONFLICT', true, 'expected ' + expect + ' found ' + (cur[0] !== undefined ? cur[0] : 'none'));
      }
    }
    // 3. attempts: close / update open rows first, then insert new ones (one OPEN attempt per request)
    const db = await readChecked(c, 'SELECT to_jsonb(a) AS r FROM jobs.po_document_attempt a WHERE a.request_id = ' + lit(id),
      (v: unknown, i: number): AttemptRow => checkAttemptRow(isObj(v) ? v['r'] : v, i));
    const byNo = new Map(db.map((r) => [r.attempt_no, attemptFromRow(r)]));
    const inserts: Array<{ a: JobAttempt; m: ReturnType<typeof attemptToDb> }> = [];
    for (const x of attemptRows) {
      const a = x.a, m = x.m;
      const ex = byNo.get(a.attempt_no);
      if (!ex) { inserts.push(x); continue; }
      if (stable(ex) === stable(a)) continue;
      // a closed row is updated only to let C's guard refuse it (ATTEMPT_CLOSED_IMMUTABLE): never silently skipped
      await c.rows('UPDATE jobs.po_document_attempt SET outcome = ' + lit(m.outcome) + ', phase = ' + lit(m.phase) + ', closed_at = ' + (m.open ? 'NULL' : 'clock_timestamp()') +
        ', fence_token = ' + lit(fence) + ', detail = ' + jsonLit(a) + ' WHERE request_id = ' + lit(id) + ' AND attempt_no = ' + lit(a.attempt_no) + ' RETURNING attempt_no');
    }
    for (const { a, m } of inserts) {
      await c.rows('INSERT INTO jobs.po_document_attempt (request_id, attempt_no, worker_id, actor_id_claim, fence_token, outcome, phase, closed_at, detail) VALUES (' +
        [lit(id), lit(a.attempt_no), lit(a.worker_id), lit(a.actor_id || null), lit(fence), lit(m.outcome), lit(m.phase), m.open ? 'NULL' : 'clock_timestamp()', jsonLit(a)].join(', ') + ') RETURNING attempt_no');
    }
    // 4. J6 content claim on the first render intent of this request (C: jobs.po_document_content_claim)
    if (state === 'RENDER_PENDING' && digest && o.testOnlyDisableContentClaim !== true) {
      const own = await readChecked(c, 'SELECT content_digest_sha256 FROM jobs.po_document_content_claim WHERE request_id = ' + lit(id), colText(K_CLAIM, 'content_digest_sha256'));
      if (own.length === 0) {
        const regen = await readChecked(c, 'SELECT command_ref FROM jobs.po_document_regenerate_command WHERE request_id = ' + lit(id), colText(K_REGEN, 'command_ref'));
        const mx = await readChecked(c, 'SELECT max(generation_no) AS g FROM jobs.po_document_content_claim WHERE purchase_order_id = ' + lit(po) + ' AND content_digest_sha256 = ' + lit(digest), colIntN(K_CLAIM, 'g'));
        const prev = mx[0] ?? 0;
        const isRegen = regen.length > 0 && prev > 0;
        if (isRegen) {
          // 3A (OD-20261218-03): an explicit regenerate never renders while the previous generation of the SAME PO +
          // content is unsettled (open / RETRYABLE / HOLD_UNKNOWN): that outcome must be queried and resolved first.
          const ps = await readChecked(c, 'SELECT j.state FROM jobs.po_document_content_claim cc JOIN jobs.po_document_job j ON j.request_id = cc.request_id' +
            ' WHERE cc.purchase_order_id = ' + lit(po) + ' AND cc.content_digest_sha256 = ' + lit(digest) + ' AND cc.generation_no = ' + lit(prev), colText(K_JOB, 'state'));
          const prevState = ps[0] ?? '';
          if (REGENERATE_SETTLED_STATES.indexOf(prevState) < 0) {
            const ow = await readChecked(c, 'SELECT * FROM jobs.po_document_content_claim WHERE purchase_order_id = ' + lit(po) +
              ' AND content_digest_sha256 = ' + lit(digest) + ' AND generation_no = ' + lit(prev), checkContentClaimRow);
            const owner = ow[0];
            const conflict: J6Conflict = { request_id: id, purchase_order_id: po, content_digest_sha256: digest, owner_request_id: owner ? owner.request_id : '', owner_generation_no: prev, regenerate: true };
            j6.set(id, conflict);
            throw new PersistError('J6_CONTENT_CLAIMED', true, 'regenerate refused: generation ' + prev + ' of PO ' + po + ' is ' + (prevState || 'unreadable') + ' (not settled)', { ...conflict });
          }
        }
        const gen = isRegen ? prev + 1 : 1;
        const ins = await readChecked(c, 'INSERT INTO jobs.po_document_content_claim (purchase_order_id, content_digest_sha256, generation_no, request_id, claim_mode, regenerate_command_ref) VALUES (' +
          [lit(po), lit(digest), lit(gen), lit(id), lit(isRegen ? 'REGENERATE' : 'FIRST'), lit(isRegen ? regen[0] ?? null : null)].join(', ') + ') ON CONFLICT DO NOTHING RETURNING generation_no', colInt(K_CLAIM, 'generation_no'));
        if (ins.length === 0) {
          const ow = await readChecked(c, 'SELECT * FROM jobs.po_document_content_claim WHERE purchase_order_id = ' + lit(po) +
            ' AND content_digest_sha256 = ' + lit(digest) + ' ORDER BY generation_no DESC LIMIT 1', checkContentClaimRow);
          const owner = ow[0];
          const conflict: J6Conflict = { request_id: id, purchase_order_id: po, content_digest_sha256: digest, owner_request_id: owner ? owner.request_id : '', owner_generation_no: owner ? owner.generation_no : 0 };
          j6.set(id, conflict);
          throw new PersistError('J6_CONTENT_CLAIMED', true, 'PO ' + po + ' content ' + digest.slice(0, 12) + ' owned by ' + conflict.owner_request_id, { ...conflict });
        }
      }
    }
    // 5. local artifact index (create-if-absent by render_key; LOCAL adapter only)
    if (state === 'DONE' && isObj(rec.artifact) && rec.artifact['adapter'] === 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE' && rec.render_key) {
      const a = rec.artifact;
      await c.rows('INSERT INTO jobs.local_artifact (render_key, artifact_id, adapter, relative_path, bytes_sha256) VALUES (' +
        [lit(str(a['render_key']) || rec.render_key), lit(str(a['document_id'])), lit('LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE'), lit(str(a['relative_path']) || null), lit(str(a['bytes_sha256']) || null)].join(', ') +
        ') ON CONFLICT (render_key) DO NOTHING RETURNING render_key');
    }
    // 6. audit (terminal decisions)
    if (terminal) {
      await c.rows('INSERT INTO audit.audit_log (actor_id, actor_kind, action_id, entity_type, entity_id, decision_code, command_receipt_id, detail) VALUES (' +
        [lit(la && la.actor_id ? la.actor_id : null), lit('service'), lit(COMMAND), lit('purchase_order'), lit(po), lit('PO_JOB_' + state), lit(receiptId) + '::uuid',
          jsonLit({ request_id: id, reason: rec.reason, worker_id: worker, claims_note: 'actor_id is a recorded claim, not authority' })].join(', ') + ') RETURNING audit_id');
    }
    await applyFault(takeFault('before_commit', id, rec), c);
  }

  const registry = {
    puts, faults,
    async get(requestId: string): Promise<JobRecord | null> {
      const s = await P.get();
      return readRecord(s, requestId);
    },
    async put(requestId: string, record: JobRecord, cond: { readonly expect_version: number; readonly fence: number }): Promise<JobRecord> {
      const expect = cond.expect_version, fence = cond.fence;
      const entry: PutLogEntry = { request_id: requestId, state: String(record.state), expect_version: expect, fence, result: 'PENDING' };
      puts.push(entry);
      const refuse = (code: string, msg: string): never => { entry.result = 'REFUSED'; entry.code = code; entry.definite = true; throw new PersistError(code, true, msg); };
      if (!ID_RE.test(requestId) || record.request_id !== requestId) refuse('REGISTRY_RECORD_INVALID', 'request_id');
      if (!STATES.some((x) => x === record.state)) refuse('REGISTRY_RECORD_INVALID', 'state ' + String(record.state));
      if (!Number.isInteger(expect) || expect < 0 || !Number.isInteger(fence) || fence < 1) refuse('REGISTRY_RECORD_INVALID', 'cond');
      if (record.request_digest && record.request_digest !== 'sha256:' + sha256Hex(record.request_canonical)) refuse('REGISTRY_RECORD_INVALID', 'request_digest does not match request_canonical');
      const s = await P.get();
      let commitSent = false;
      try {
        await s.exclusive(async (c) => {
          try {
            await writeTxn(c, requestId, record, expect, fence);
          } catch (e) {
            if (!(e instanceof SessionLostError)) { try { await c.exec('ROLLBACK'); } catch { /* session gone: server rolls back */ } }
            throw e;
          }
          const ack = takeFault('after_commit', requestId, record);
          if (ack && ack.mode === 'kill_session' && o.openObserver) {
            commitSent = true;
            const pend = c.exec('COMMIT');
            pend.catch(() => undefined);
            const obs = await o.openObserver();
            try {
              for (let i = 0; i < 100; i++) {
                const r = await readChecked(obs, 'SELECT last_write_id AS w FROM jobs.po_document_job WHERE request_id = ' + lit(requestId), colTextN(K_JOB, 'w'));
                if (r.length > 0 && r[0] === (record.last_write_id ?? null)) break;
                await new Promise<void>((res) => { setTimeout(res, 20); });
              }
            } finally { await obs.close(); }
            c.session.kill('fault kill_session after commit visible');
            await pend.catch(() => undefined);
            throw new PersistError('REGISTRY_ACK_LOST', false, 'commit visible to another session; this session was killed before its answer was used (injected)');
          }
          commitSent = true;
          await c.exec('COMMIT');
          if (ack && ack.mode === 'ack_lost') throw new PersistError('REGISTRY_ACK_LOST', false, 'committed, acknowledgement dropped (injected)');
        });
      } catch (e) {
        if (e instanceof PersistError) { entry.result = e.definite ? 'REFUSED' : 'UNKNOWN'; entry.code = e.code; entry.definite = e.definite; throw e; }
        if (e instanceof PgError) { entry.result = 'REFUSED'; entry.code = e.code; entry.definite = !commitSent; throw new PersistError(e.code, !commitSent, e.pgMessage, { sqlstate: e.sqlstate }); }
        if (e instanceof SessionLostError) { entry.result = 'UNKNOWN'; entry.code = commitSent ? 'REGISTRY_ACK_LOST' : 'PG_SESSION_LOST'; entry.definite = !commitSent; throw new PersistError(entry.code, !commitSent, e.message); }
        entry.result = 'UNKNOWN'; entry.code = 'REGISTRY_WRITE_UNKNOWN'; entry.definite = false;
        throw new PersistError('REGISTRY_WRITE_UNKNOWN', false, String(e));
      }
      entry.result = 'APPLIED';
      const back = await readRecord(await P.get(), requestId);
      if (!back) throw new PersistError('REGISTRY_ACK_LOST', false, 'committed row not readable');
      log('put ' + requestId + ' ' + entry.state + ' v' + back.version + ' fence ' + fence);
      return back;
    }
  };

  const lease = {
    log: leaseLog,
    async acquire(key: string, owner: string, ttlMs: number): Promise<LeaseResult> {
      const ttl = Math.max(1, Math.min(3600000, Math.floor(ttlMs)));
      const s = await P.get();
      const r = await readChecked(s,
        'SELECT a.ok, a.token, (extract(epoch FROM a.expires_at) * 1000)::bigint AS exp_ms, a.took_over, a.holder, p.prev FROM ' +
        '(SELECT (SELECT l.holder FROM jobs.lease l WHERE l.lease_key = ' + lit(key) + ') AS prev) p CROSS JOIN LATERAL jobs.lease_acquire(' + lit(key) + ', ' + lit(owner) + ', ' + lit(ttl) + ') a', checkLeaseAcquireRow);
      const x = r[0];
      if (!x) throw new PersistError('LEASE_NO_ANSWER', false);
      if (x.ok && typeof x.token === 'number') {
        const tk = x.took_over ? (x.prev || '(expired holder)') : null;
        leaseLog.push({ op: 'acquire', key, owner, ok: true, token: x.token, took_over: tk });
        return { ok: true, token: x.token, expires_at: num(x.exp_ms), took_over: tk };
      }
      leaseLog.push({ op: 'acquire', key, owner, ok: false });
      return x.holder ? { ok: false, holder: x.holder, expires_at: num(x.exp_ms) } : { ok: false, expires_at: num(x.exp_ms) };
    },
    async release(key: string, token: number): Promise<{ readonly released: boolean }> {
      const s = await P.get();
      const r = await readChecked(s, 'SELECT jobs.lease_release(' + lit(key) + ', ' + lit(token) + ') AS released', colBool('jobs.lease_release', 'released'));
      const released = r[0] === true;
      leaseLog.push({ op: 'release', key, ok: released, token });
      return { released };
    }
  };

  // round g: the fault seam is armed only by the explicit test option; otherwise the array is frozen (push throws) and
  // takeGateFault never consults it
  const seamArmed = o.testOnlyGateFaults === true;
  const gateFaults: GateCommitFault[] = [];
  if (!seamArmed) Object.freeze(gateFaults);
  const statusWait = Math.max(0, Math.min(60000, Math.floor(o.gateStatusWaitMs ?? 10000)));
  const K_XACT = 'pg_xact_status';
  /** the committed / aborted state of xid8 `xid` from the server's commit log, read on a live session (re-opened when
   *  the gate's session died), polling while it is still 'in progress' (the old backend has not finished yet) */
  async function resolveCommit(xid: string | null, f: GateCommitFault | null): Promise<GateCommitResolution> {
    if (xid === null) return 'NO_WRITE';
    if (f && f.status === 'UNAVAILABLE') return 'UNRESOLVED';
    const until = Date.now() + statusWait;
    for (;;) {
      let st: string | null = null;
      try {
        const r = await readChecked(await P.get(), 'SELECT pg_xact_status(' + lit(xid) + '::xid8)::text AS st', colTextN(K_XACT, 'st'));
        st = r[0] ?? null;
      } catch { st = null; }   // a failed read proves nothing: keep polling, never ABORTED (round h E: GM14 / GM15 / GM16, real)
      if (st === 'committed') return 'COMMITTED';
      if (st === 'aborted') return 'ABORTED';
      if (Date.now() >= until) return 'UNRESOLVED';
      await new Promise<void>((res) => { setTimeout(res, 25); });
    }
  }
  function takeGateFault(label: string): GateCommitFault | null {
    if (!seamArmed) return null;
    for (const f of gateFaults) if (f.times > 0 && f.match(label)) { f.times--; return f; }
    return null;
  }

  const gate: RequestGate = {
    faults: gateFaults,
    faultSeamArmed: seamArmed,
    async run<T>(fn: (t: GateTxn) => Promise<{ readonly commit: boolean; readonly value: T }>, label?: string): Promise<T> {
      const s = await P.get();
      const failed: { v: { value: T; xid: string | null; err: string; fault: GateCommitFault | null } | null } = { v: null };
      const out = await s.exclusive(async (c): Promise<T> => {
        const t: GateTxn = {
          async scopeForShare(po: string): Promise<PoScopeRow> { return scopeOf(await readChecked(c, SCOPE_SQL(po, true), scopeRowCheck)); },
          async boundPo(requestId: string): Promise<string | null> {
            const r = await readChecked(c, 'SELECT purchase_order_id FROM jobs.po_request_binding WHERE request_id = ' + lit(requestId), colText(K_BIND, 'purchase_order_id'));
            return r[0] ?? null;
          },
          async bind(requestId: string, po: string, actorClaim: string): Promise<string> {
            const r = await readChecked(c, 'SELECT jobs.po_request_bind(' + [lit(requestId), lit(po), lit('SERVICE_GATE'), lit(actorClaim || null)].join(', ') + ') AS purchase_order_id', colTextN(K_BIND, 'purchase_order_id'));
            const b = r[0];
            if (typeof b !== 'string' || b === '') throw new PersistError('REQUEST_BINDING_NO_ANSWER', true, requestId);
            return b;
          },
          async bindingCreatedHere(requestId: string): Promise<boolean> {
            // round h (E, B3): the SQL text is byte-identical to round g; it is now built by the exported createdHereSql so
            // that its xid8 -> xid32 conversion is unit-tested at epoch > 0 (GM17)
            const r = await readChecked(c, 'SELECT ' + createdHereSql('b.xmin', 'pg_current_xact_id_if_assigned()') + ' AS mine' +
              ' FROM jobs.po_request_binding b WHERE b.request_id = ' + lit(requestId), colBool(K_BIND, 'mine'));
            return r[0] === true;
          }
        };
        await c.exec('BEGIN');
        let res: { readonly commit: boolean; readonly value: T };
        try { res = await fn(t); } catch (e) {
          if (!(e instanceof SessionLostError)) { try { await c.exec('ROLLBACK'); } catch { /* session gone: the server rolls back */ } }
          throw e;
        }
        if (!res.commit) { await c.exec('ROLLBACK'); return res.value; }
        // the transaction's own xid (null: nothing written / locked), read BEFORE COMMIT so that a failed COMMIT can be
        // resolved afterwards from the commit log. If this read fails the transaction is aborted (or the session is
        // gone before COMMIT was sent): roll back and re-throw, nothing of it persists (a plain gate failure).
        let xid: string | null;
        try {
          const xr = await readChecked(c, 'SELECT pg_current_xact_id_if_assigned()::text AS x', colTextN(K_XACT, 'x'));
          xid = xr[0] ?? null;
        } catch (e) {
          if (!(e instanceof SessionLostError)) { try { await c.exec('ROLLBACK'); } catch { /* session gone: the server rolls back */ } }
          throw e;
        }
        const f = label !== undefined ? takeGateFault(label) : null;
        try {
          if (f && f.mode === 'kill_before_commit') {
            c.session.kill('fault kill_before_commit');
            await c.exec('COMMIT');                                   // rejects: the session is gone, COMMIT never sent
          } else if (f && f.mode === 'kill_during_commit') {
            const pend = c.exec('COMMIT');                            // written to the session synchronously ...
            pend.catch(() => undefined);
            c.session.kill('fault kill_during_commit');               // ... and the session is killed at once
            await pend;
          } else if (f && f.mode === 'hook_during_commit' && typeof f.during === 'function') {
            const pend = c.exec('COMMIT');                            // written to the session synchronously ...
            pend.catch(() => undefined);
            const sess = c.session;
            try { await f.during({ xid, killClient: () => { sess.kill('fault hook_during_commit killClient'); } }); }
            finally { if (sess.alive) sess.kill('fault hook_during_commit end'); } // ... the test decided the server side
            await pend;
          } else if (f && f.mode === 'kill_after_commit_visible' && o.openObserver && xid !== null) {
            const pend = c.exec('COMMIT');
            pend.catch(() => undefined);
            const obs = await o.openObserver();
            try {
              for (let i = 0; i < 200; i++) {
                const r = await readChecked(obs, 'SELECT pg_xact_status(' + lit(xid) + '::xid8)::text AS st', colTextN(K_XACT, 'st'));
                if (r[0] === 'committed') break;
                await new Promise<void>((res2) => { setTimeout(res2, 20); });
              }
            } finally { await obs.close(); }
            c.session.kill('fault kill_after_commit_visible');
            await pend.catch(() => undefined);
            throw new Error('INJECTED_SESSION_KILLED_AFTER_COMMIT_VISIBLE');
          } else {
            await c.exec('COMMIT');
          }
          if (f && f.mode === 'ack_lost') throw new Error('INJECTED_ACK_LOST: committed, acknowledgement dropped');
        } catch (e) {
          // the COMMIT's answer is not a success: resolved below, OUTSIDE this exclusive hold (the status read may need
          // this very session)
          failed.v = { value: res.value, xid, err: e instanceof PgError ? 'PG_' + e.sqlstate + ' ' + e.pgMessage : e instanceof Error ? e.message : String(e), fault: f };
        }
        return res.value;
      });
      const fl = failed.v;
      if (fl !== null) {
        const resolution = await resolveCommit(fl.xid, fl.fault);
        log('gate COMMIT failed' + (label ? ' ' + label : '') + ' xid ' + String(fl.xid) + ' -> ' + resolution + ' (' + fl.err.slice(0, 120) + ')');
        throw new GateCommitError(resolution, fl.value, fl.xid, fl.err);
      }
      return out;
    },
    async scope(po: string): Promise<PoScopeRow> { return scopeOf(await readChecked(await P.get(), SCOPE_SQL(po, false), scopeRowCheck)); }
  };

  const K_EFF = 'jobs.po_service_call_effect';
  const snapRow: RowCheck<EffectSnapshot> = (v, i) => ({
    job_state: colTextN(K_EFF, 'job_state')(v, i), job_version: colIntN(K_EFF, 'job_version')(v, i), attempts: colInt(K_EFF, 'attempts')(v, i),
    outbox_events: colInt(K_EFF, 'outbox_events')(v, i), artifact_index: colInt(K_EFF, 'artifact_index')(v, i),
    regenerate_commands: colInt(K_EFF, 'regenerate_commands')(v, i), bound: colBool(K_EFF, 'bound')(v, i)
  });
  const snapJson = (s: EffectSnapshot | null): string => (s ? jsonLit({ ...s }) : 'NULL');
  const effects: EffectJournal = {
    async snapshot(requestId: string): Promise<EffectSnapshot> {
      const x = lit(requestId);
      const r = await readChecked(await P.get(),
        'SELECT (SELECT j.state FROM jobs.po_document_job j WHERE j.request_id = ' + x + ') AS job_state,' +
        ' (SELECT j.version::int FROM jobs.po_document_job j WHERE j.request_id = ' + x + ') AS job_version,' +
        ' (SELECT count(*)::int FROM jobs.po_document_attempt a WHERE a.request_id = ' + x + ') AS attempts,' +
        ' (SELECT count(*)::int FROM outbox.outbox_events e WHERE e.dedupe_key = ' + lit('PO_DOCUMENT_GENERATED:' + requestId) + ') AS outbox_events,' +
        ' (SELECT count(*)::int FROM jobs.local_artifact la JOIN jobs.po_document_job j ON j.render_key = la.render_key WHERE j.request_id = ' + x + ') AS artifact_index,' +
        ' (SELECT count(*)::int FROM jobs.po_document_regenerate_command c WHERE c.request_id = ' + x + ') AS regenerate_commands,' +
        ' EXISTS (SELECT 1 FROM jobs.po_request_binding b WHERE b.request_id = ' + x + ') AS bound', snapRow);
      const s = r[0];
      if (!s) throw new PersistError('EFFECT_SNAPSHOT_NO_ROW', true, requestId);
      return s;
    },
    async record(e: CallEffectRecord): Promise<number> {
      const r = await readChecked(await P.get(), 'INSERT INTO jobs.po_service_call_effect (op, request_id, purchase_order_id, actor_id_claim, worker_id, binding,' +
        ' regenerate_command, machine, before_snapshot, after_snapshot, disclosure, public_reason, internal_cause) VALUES (' +
        [lit(e.op), lit(e.request_id), lit(e.purchase_order_id), lit(e.actor_id_claim || null), lit(e.worker_id), lit(e.binding), lit(e.regenerate_command),
          lit(e.machine), snapJson(e.before), snapJson(e.after), lit(e.disclosure), lit(e.public_reason), lit(e.internal_cause.slice(0, 400))].join(', ') +
        ') RETURNING effect_id', colInt(K_EFF, 'effect_id'));
      const id = r[0];
      if (id === undefined) throw new PersistError('EFFECT_RECORD_NO_ID', false, e.request_id);
      return id;
    },
    // round i (E1): watermark + re-check for an effect write whose answer was lost, late or an error
    async mark(requestId: string): Promise<number> {
      const r = await readChecked(await P.get(), 'SELECT coalesce(max(effect_id), 0)::text AS m FROM jobs.po_service_call_effect WHERE request_id = ' + lit(requestId), colText(K_EFF, 'm'));
      const m = Number(r[0]);
      if (r.length !== 1 || !/^[0-9]{1,15}$/.test(String(r[0])) || !Number.isSafeInteger(m)) throw new PersistError('EFFECT_MARK_INVALID', true, requestId);
      return m;
    },
    async lookup(requestId: string, afterEffectId: number): Promise<ReadonlyArray<CallEffectRow>> {
      if (!Number.isSafeInteger(afterEffectId) || afterEffectId < 0) throw new PersistError('EFFECT_LOOKUP_ARGUMENT_INVALID', true, requestId);
      const sql = 'SELECT effect_id::text AS effect_id, op, purchase_order_id, actor_id_claim, worker_id, binding, regenerate_command, machine, disclosure, public_reason, internal_cause' +
        ' FROM jobs.po_service_call_effect WHERE request_id = ' + lit(requestId) + ' AND effect_id > ' + lit(afterEffectId) + ' ORDER BY effect_id';
      const rowCheck: RowCheck<CallEffectRow> = (v, i) => {
        const idText = colText(K_EFF, 'effect_id')(v, i), id = Number(idText);
        if (!/^[0-9]{1,15}$/.test(idText) || !Number.isSafeInteger(id)) throw new PersistError('ROW_INVALID', true, K_EFF + ' effect_id ' + idText);
        return { effect_id: id, op: colText(K_EFF, 'op')(v, i), purchase_order_id: colText(K_EFF, 'purchase_order_id')(v, i), actor_id_claim: colTextN(K_EFF, 'actor_id_claim')(v, i),
          worker_id: colText(K_EFF, 'worker_id')(v, i), binding: colText(K_EFF, 'binding')(v, i), regenerate_command: colText(K_EFF, 'regenerate_command')(v, i),
          machine: colText(K_EFF, 'machine')(v, i), disclosure: colText(K_EFF, 'disclosure')(v, i), public_reason: colText(K_EFF, 'public_reason')(v, i), internal_cause: colText(K_EFF, 'internal_cause')(v, i) };
      };
      // an independent session when the store has one: the write being re-checked may still hold the main session
      if (o.openObserver) {
        const obs = await o.openObserver();
        try { return Object.freeze(await readChecked(obs, sql, rowCheck)); } finally { try { await obs.close(); } catch { /* best effort */ } }
      }
      return Object.freeze(await readChecked(await P.get(), sql, rowCheck));
    }
  };

  const K_REUSE = 'jobs.po_document_job (reuse evidence)';
  const jsonCell = (kind: string, k: string): RowCheck<Json> => (v, i) => { cell(v, kind, i, k); return jsonN(isObj(v) ? v : {}, k, kind, i); };
  const reuseRow: RowCheck<ReuseEvidenceRow> = (v, i) => ({
    found: true, state: colText(K_REUSE, 'state')(v, i), purchase_order_id: colText(K_REUSE, 'purchase_order_id')(v, i),
    digest: colTextN(K_REUSE, 'digest')(v, i), render_key: colTextN(K_REUSE, 'render_key')(v, i), receipt: jsonCell(K_REUSE, 'receipt')(v, i),
    artifact: jsonCell(K_REUSE, 'artifact')(v, i), request_sha256: colText(K_REUSE, 'request_sha256')(v, i), bound_po: colTextN(K_REUSE, 'bound_po')(v, i),
    rc_class: colTextN(K_REUSE, 'rc_class')(v, i), rc_intent: colTextN(K_REUSE, 'rc_intent')(v, i), rc_writes: colIntN(K_REUSE, 'rc_writes')(v, i),
    rc_id: colTextN(K_REUSE, 'rc_id')(v, i), indexed_artifact: colTextN(K_REUSE, 'indexed_artifact')(v, i), claim_rows: colInt(K_REUSE, 'claim_rows')(v, i)
  });
  const reuse: ReuseVerifier = {
    async verify(ownerRequestId: string, po: string, digestHex: string): Promise<ReuseVerdict> {
      if (!ID_RE.test(ownerRequestId) || !/^[0-9a-f]{64}$/.test(digestHex)) return reuseVerdict(ownerRequestId, po, digestHex, null);
      const x = lit(ownerRequestId);
      const rcq = (col: string): string => '(SELECT ' + col + ' FROM outbox.command_receipts r WHERE r.command_type = ' + lit(COMMAND) + ' AND r.idempotency_key = j.request_id)';
      const rows = await readChecked(await P.get(),
        'SELECT j.state, j.purchase_order_id, j.source_digest_sha256 AS digest, j.render_key, j.receipt, j.artifact, j.request_sha256,' +
        ' (SELECT b.purchase_order_id FROM jobs.po_request_binding b WHERE b.request_id = j.request_id) AS bound_po,' +
        ' ' + rcq('r.outcome_class') + ' AS rc_class, ' + rcq('r.intent_hash') + ' AS rc_intent, ' + rcq('r.business_writes') + ' AS rc_writes, ' + rcq('r.receipt_id::text') + ' AS rc_id,' +
        ' (SELECT la.artifact_id FROM jobs.local_artifact la WHERE la.render_key = j.render_key) AS indexed_artifact,' +
        ' (SELECT count(*)::int FROM jobs.po_document_content_claim cc WHERE cc.request_id = j.request_id AND cc.purchase_order_id = ' + lit(po) + ' AND cc.content_digest_sha256 = ' + lit(digestHex) + ') AS claim_rows' +
        ' FROM jobs.po_document_job j WHERE j.request_id = ' + x, reuseRow);
      return reuseVerdict(ownerRequestId, po, digestHex, rows[0] ?? null);
    }
  };
  const manualResolution: ManualResolutionAudit = {
    async record(e: ManualResolutionAuditEntry): Promise<number> {
      const rid = e.request_id !== null && ID_RE.test(e.request_id) ? e.request_id : null;
      const detail = {
        request_id: rid, stage: CODE_RE.test(e.stage) ? e.stage : 'UNCLASSIFIED', cause: e.cause.slice(0, 400),
        decision_requested: CODE_RE.test(e.decision_requested) ? e.decision_requested : 'UNRECOGNISED', answered: e.answered,
        named_resolver_required: true, executed: false, policy: 'OD-20261218-03 3A MANUAL_RESOLVE: default deny until named identity and roles exist',
        claims_note: 'actor_id is a recorded claim, not authority'
      };
      const r = await readChecked(await P.get(), 'INSERT INTO audit.audit_log (actor_id, actor_kind, action_id, entity_type, entity_id, decision_code, detail) VALUES (' +
        [lit(e.actor_id), lit('service'), lit('PO_DOCUMENT_MANUAL_RESOLUTION'), lit('po_document_request'), lit(rid), lit('PO_DOCUMENT_MANUAL_RESOLUTION_DEFAULT_DENY'), jsonLit(detail)].join(', ') +
        ') RETURNING audit_id', colInt('audit.audit_log', 'audit_id'));
      const id = r[0];
      if (id === undefined) throw new PersistError('MANUAL_RESOLUTION_AUDIT_NO_ID', false, String(rid));
      return id;
    }
  };

  const gateCommitAudit: GateCommitAudit = {
    async record(e: GateCommitAuditEntry): Promise<number> {
      const rid = ID_RE.test(e.request_id) ? e.request_id : null;
      const detail = {
        request_id: rid, op: CODE_RE.test(e.op) ? e.op : 'UNCLASSIFIED', purchase_order_id: e.purchase_order_id.slice(0, 128),
        resolution: GATE_COMMIT_RESOLUTIONS.indexOf(e.resolution) >= 0 ? e.resolution : 'UNRESOLVED', binding_intent: CODE_RE.test(e.binding_intent) ? e.binding_intent : 'UNCLASSIFIED',
        xid: e.xid !== null && /^[0-9]{1,20}$/.test(e.xid) ? e.xid : null, commit_error: e.commit_error.slice(0, 200), answered: CODE_RE.test(e.answered) ? e.answered : 'UNCLASSIFIED',
        claims_note: 'actor_id is a recorded claim, not authority'
      };
      const r = await readChecked(await P.get(), 'INSERT INTO audit.audit_log (actor_id, actor_kind, action_id, entity_type, entity_id, decision_code, detail) VALUES (' +
        [lit(e.actor_id || null), lit('service'), lit('PO_DOCUMENT_SERVICE_GATE'), lit('po_document_request'), lit(rid), lit(GATE_COMMIT_AUDIT_CODE), jsonLit(detail)].join(', ') +
        ') RETURNING audit_id', colInt('audit.audit_log', 'audit_id'));
      const id = r[0];
      if (id === undefined) throw new PersistError('GATE_COMMIT_AUDIT_NO_ID', false, String(rid));
      return id;
    }
  };

  return {
    registry, lease, provider: P, gate, effects, reuse, manualResolution, gateCommitAudit,
    clock: { now: (): number => Date.now() },
    j6Conflict: (requestId: string): J6Conflict | null => j6.get(requestId) ?? null,
    async registerRegenerate(commandRef: string, requestId: string, purchaseOrderId: string, actorClaim: string | null) {
      if (!ID_RE.test(commandRef) || !ID_RE.test(requestId)) return { ok: false as const, reason: 'REGENERATE_ARGUMENT_INVALID' };
      const s = await P.get();
      const r = await readChecked(s, 'INSERT INTO jobs.po_document_regenerate_command (command_ref, request_id, purchase_order_id, actor_id_claim) VALUES (' +
        [lit(commandRef), lit(requestId), lit(purchaseOrderId), lit(actorClaim)].join(', ') + ') ON CONFLICT DO NOTHING RETURNING command_ref', colText(K_REGEN, 'command_ref'));
      if (r.length > 0) return { ok: true as const, created: true };
      const ex = await readChecked(s, 'SELECT command_ref, request_id, purchase_order_id FROM jobs.po_document_regenerate_command WHERE command_ref = ' + lit(commandRef) + ' OR request_id = ' + lit(requestId),
        (v: unknown, i: number) => ({ command_ref: colText(K_REGEN, 'command_ref')(v, i), request_id: colText(K_REGEN, 'request_id')(v, i), purchase_order_id: colText(K_REGEN, 'purchase_order_id')(v, i) }));
      const same = ex.length === 1 && ex[0] && ex[0].command_ref === commandRef && ex[0].request_id === requestId && ex[0].purchase_order_id === purchaseOrderId;
      return same ? { ok: true as const, created: false } : { ok: false as const, reason: 'REGENERATE_COMMAND_REF_OR_REQUEST_REUSED' };
    }
  };
}

/** CAS on a core table's sys_row_version (C 0005). Returns the new version, or null when expect did not match. */
export async function casUpdateCore(c: { rows<R>(sql: string): Promise<R[]>; rowsAs?<R>(sql: string, check: RowCheck<R>): Promise<R[]> }, table: string, pkCol: string, pk: string, expectVersion: number, set: Readonly<Record<string, string | null>>): Promise<number | null> {
  const ident = /^[a-z_][a-z0-9_]{0,62}$/;
  if (!ident.test(table) || !ident.test(pkCol) || Object.keys(set).some((k) => !ident.test(k) || k.startsWith('sys_'))) throw new Error('CORE_CAS_IDENTIFIER_INVALID');
  const sets = Object.keys(set).map((k) => '"' + k + '" = ' + lit(set[k] ?? null));
  const r = await readChecked(c, 'UPDATE core."' + table + '" SET ' + sets.concat(['sys_row_version = sys_row_version + 1']).join(', ') +
    ' WHERE "' + pkCol + '" = ' + lit(pk) + ' AND sys_row_version = ' + lit(expectVersion) + ' RETURNING sys_row_version', colInt('core.' + table, 'sys_row_version'));
  return r[0] ?? null;
}
