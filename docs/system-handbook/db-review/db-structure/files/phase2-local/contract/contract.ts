// CANDIDATE (offline, local only) - NOT the production server, NOT deployed, NOT Send PO.
// AUTHORITATIVE PO DOCUMENT JOB CONTRACT (P2-INTEGRATION-01, agent A, round 2026-12-18 b).
//
// One contract for the four layers that used to be held together by private translation:
//   A's cjs job (po_job_state_machine.cjs), D's TS job (ts/src/job.ts), C's SQL (db 0008 + persist 0010) and E's
//   persist adapter (persist/src/pg_store.ts).
// What guarantees agreement differs PER LAYER (CONTRACT.md "Guarantee per layer"); no single check covers all four:
//   * TS importers (ts/src/adapters.ts, ts/src/job.ts, persist/src/*.ts): the TS typecheck - they import these types,
//     so a shape change here fails THEIR typecheck. Only TS importers are covered by it.
//   * cjs job: cannot import TypeScript; it carries copies of the constants, and ts/test/job.test.ts "contract: cjs
//     constants" asserts they equal the ones below. Guaranteed by that test run, not by the typecheck.
//   * SQL: guaranteed by the migrations' runtime constraints / triggers, proven by the real-DB tests
//     (contract_shared, authz, race suites); a typecheck never sees SQL.
//
// Pure: no Node built-ins, no I/O. Explained in CONTRACT.md (same folder).

export const PO_JOB_CONTRACT_VERSION = 'PO_JOB_CONTRACT_V2';
/** V1 = the implicit ADAPTERS_V1 / PO_JOB_RECORD_V1 shapes of round 2026-12-18 (a). A record without contract_version is V1. */
export const PO_JOB_CONTRACT_VERSIONS = Object.freeze(['PO_JOB_CONTRACT_V1', 'PO_JOB_CONTRACT_V2'] as const);
export type PoJobContractVersion = (typeof PO_JOB_CONTRACT_VERSIONS)[number];

// ------------------------------------------------------------------ request
export const COMMAND = 'PO_DOCUMENT_GENERATE_V1';
export const REQUEST_FORMAT = 'PO_JOB_REQUEST_V1';
export const RECORD_FORMAT = 'PO_JOB_RECORD_V1';
export const REQUEST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const OPTION_KEYS = Object.freeze(['order_date_candidate', 'deposit_due_date_candidate', 'template_fields', 'template_mapped_values', 'expected_source_checksum'] as const);
/** request options that are render inputs (expected_source_checksum is a guard, not a render input) */
export const RENDER_OPTION_KEYS = Object.freeze(['order_date_candidate', 'deposit_due_date_candidate', 'template_fields', 'template_mapped_values'] as const);
export interface JobRequest {
  readonly request_id: string;
  readonly command: typeof COMMAND;
  /** passed to the core as given (string or finite number): legacy F1 stays reproduced */
  readonly purchase_order_id: string | number;
  readonly options?: Readonly<Record<string, unknown>>;
}

// ------------------------------------------------------------------ stored job state
export type JobState = 'RESERVED' | 'RENDER_PENDING' | 'RETRYABLE' | 'HOLD_UNKNOWN' | 'DONE' | 'REFUSED' | 'HOLD_ORPHAN_DRIFT';
export const JOB_STATES: ReadonlyArray<JobState> = Object.freeze(['RESERVED', 'RENDER_PENDING', 'RETRYABLE', 'HOLD_UNKNOWN', 'DONE', 'REFUSED', 'HOLD_ORPHAN_DRIFT'] as const);
export const TERMINAL_STATES: ReadonlyArray<JobState> = Object.freeze(['DONE', 'REFUSED', 'HOLD_ORPHAN_DRIFT'] as const);
export const HOLD_STATES: ReadonlyArray<JobState> = Object.freeze(['HOLD_UNKNOWN', 'HOLD_ORPHAN_DRIFT'] as const);
/** allowed registry state changes ('' = no record yet). Same rows as jobs.po_job_transition_rule (0008, '(none)' = ''). */
export const TRANSITIONS: Readonly<Record<string, ReadonlyArray<JobState>>> = Object.freeze({
  '': Object.freeze(['RESERVED'] as const),
  RESERVED: Object.freeze(['RESERVED', 'RENDER_PENDING', 'REFUSED', 'RETRYABLE'] as const),
  RENDER_PENDING: Object.freeze(['RESERVED', 'DONE', 'RETRYABLE', 'HOLD_UNKNOWN', 'HOLD_ORPHAN_DRIFT'] as const),
  RETRYABLE: Object.freeze(['RESERVED'] as const),
  HOLD_UNKNOWN: Object.freeze(['RESERVED', 'DONE', 'HOLD_ORPHAN_DRIFT'] as const),
  DONE: Object.freeze<JobState[]>([]), REFUSED: Object.freeze<JobState[]>([]), HOLD_ORPHAN_DRIFT: Object.freeze<JobState[]>([])
});

// ------------------------------------------------------------------ attempts (ONE representation of "not settled")
/**
 * An attempt is OPEN (not settled) exactly when outcome === 'OPEN' and closed_at is absent. Its phase says how far it
 * got. "Render outcome UNKNOWN, not yet settled" is an OPEN attempt in phase RENDER_OUTCOME_UNKNOWN; it is settled
 * exactly once, later, by closing that same attempt (ADOPTED_AFTER_LOOKUP / ORPHAN_HELD / LOOKUP_NOT_FOUND).
 * A closed attempt (final outcome + closed_at) is never changed again: C's trigger ATTEMPT_CLOSED_IMMUTABLE in SQL, and
 * both jobs refuse to touch one (JOB_INTERNAL ATTEMPT_ALREADY_CLOSED). SQL: outcome = 'OPEN', closed_at NULL and
 * phase = the same phase string (persist 0010 column jobs.po_document_attempt.phase). No layer maps it to anything else.
 */
export const ATTEMPT_OPEN = 'OPEN';
export type AttemptPhase = 'RESERVED' | 'RENDER_PENDING' | 'RENDER_OUTCOME_UNKNOWN';
export const ATTEMPT_PHASES: ReadonlyArray<AttemptPhase> = Object.freeze(['RESERVED', 'RENDER_PENDING', 'RENDER_OUTCOME_UNKNOWN'] as const);
/** final outcomes written by the jobs and the J6 service (C's CHECK: ^[A-Z][A-Z0-9_]{0,63}$). */
export const CLOSED_ATTEMPT_OUTCOMES = Object.freeze([
  'DONE', 'ADOPTED_AFTER_LOOKUP', 'ORPHAN_HELD', 'REFUSED', 'ERROR_BEFORE_RENDER', 'ZERO_WRITE_RENDER_REJECTED',
  'ZERO_WRITE_CONFIRMED_BY_LOOKUP', 'ABANDONED_BEFORE_RENDER', 'LOOKUP_NOT_FOUND',
  'J6_REUSED_EXISTING', 'J6_DUPLICATE_CONTENT_REFUSED', 'J6_CLAIM_OWNER_NOT_DONE', 'J6_CONTENT_IN_FLIGHT',
  // round 2026-12-18 e (Owner 2A): the claim owner is DONE but not verifiably successful -> never reused
  'J6_OWNER_NOT_VERIFIABLE'
] as const);
export type ClosedAttemptOutcome = (typeof CLOSED_ATTEMPT_OUTCOMES)[number];
export interface JobAttempt {
  attempt_no: number; worker_id: string; actor_id: string; fence: number; started_at: number; lease_expires_at: number;
  took_over: string | null;
  /** 'OPEN' while not settled, otherwise a ClosedAttemptOutcome */
  outcome: string;
  /** last phase reached while open; frozen when the attempt closes */
  phase: AttemptPhase;
  render_key: string; source_checksum: string; error: string;
  /** present iff the attempt is closed */
  closed_at?: number; closed_by?: string;
  [k: string]: unknown;
}
export function isOpenAttempt(a: { readonly outcome: unknown; readonly closed_at?: unknown } | null | undefined): boolean {
  return !!a && a.outcome === ATTEMPT_OPEN && (a.closed_at === undefined || a.closed_at === null);
}
export function isAttemptPhase(v: unknown): v is AttemptPhase { return ATTEMPT_PHASES.some((x) => x === v); }

export interface JobHistoryEntry { from: string; to: JobState; at: number; fence: number; worker_id: string; attempt_no: number; reason: string; }

// ------------------------------------------------------------------ render key
/**
 * render_key = 'POJOB1:' + request_id + ':' + legacy CS source checksum ('CS' + 8 hex). Keyed by REQUEST_ID (decision
 * 2026-12-18 b): it identifies ONE request's render intent, so the renderer's create-if-absent is per request. Cross-
 * request reuse for the same PO + content is NOT the render key's job: it is the J6 content claim
 * (jobs.po_document_content_claim, PO + render digest). D's INTERFACES.md (prior round) said purchase_order_id: that
 * text was wrong; the code always used request_id. Format unchanged, so no POJOB2 and no compatibility rule is needed.
 * The key is pinned at the first RENDER_PENDING and never changes (SQL RENDER_KEY_IMMUTABLE); a render under it only
 * happens after the strong render digest matched the pin.
 */
export const RENDER_KEY_PREFIX = 'POJOB1';
export const RENDER_KEY_RE = /^POJOB1:([A-Za-z0-9][A-Za-z0-9._:-]{0,127}):(CS[0-9A-F]{8})$/;
export function renderKeyOf(requestId: string, legacySourceChecksum: string): string { return RENDER_KEY_PREFIX + ':' + requestId + ':' + legacySourceChecksum; }
export function parseRenderKey(k: string): { prefix: 'POJOB1'; request_id: string; legacy_source_checksum: string } | null {
  const m = RENDER_KEY_RE.exec(k);
  return m && m[1] !== undefined && m[2] !== undefined ? { prefix: 'POJOB1', request_id: m[1], legacy_source_checksum: m[2] } : null;
}

// ------------------------------------------------------------------ digests
/** request_digest = 'sha256:' + hex SHA-256 of the request canonical text (REQUEST_FORMAT body). */
export const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
/**
 * render_digest = 'sha256:' + hex SHA-256 of canonicalJson(fingerprinted RENDER INPUT).
 *   V1 input: { format: V1, purchase_order_id, file_name, template: { template_id, template_key, template_version,
 *              template_file_id, file_name_rule }, model, legacy_source_checksum, request_options }.
 *   V2 input: the V1 object with format = V2 plus source_version (string, or null when the source adapter has none).
 * New pins are V2. A record pinned under V1 (render_input_format V1 or absent with a pinned digest) is compared with
 * its V1 digest: the job computes both, never rewrites the pin.
 */
export const RENDER_INPUT_FORMAT_V1 = 'PO_JOB_RENDER_INPUT_V1';
export const RENDER_INPUT_FORMAT_V2 = 'PO_JOB_RENDER_INPUT_V2';
export const RENDER_INPUT_FORMATS = Object.freeze([RENDER_INPUT_FORMAT_V1, RENDER_INPUT_FORMAT_V2] as const);
export type RenderInputFormat = (typeof RENDER_INPUT_FORMATS)[number];
export const RENDER_INPUT_FORMAT_CURRENT: RenderInputFormat = RENDER_INPUT_FORMAT_V2;
/** the format a record's pin was made with (legacy rule: a pinned digest without a format is V1). '' = nothing pinned. */
export function pinnedRenderInputFormat(rec: { readonly pinned_render_digest: string; readonly render_input_format?: string | undefined }): RenderInputFormat | '' | 'UNKNOWN_FORMAT' {
  if (!rec.pinned_render_digest) return '';
  const f = rec.render_input_format;
  if (f === undefined || f === '') return RENDER_INPUT_FORMAT_V1;
  const known = RENDER_INPUT_FORMATS.find((x) => x === f);
  return known !== undefined ? known : 'UNKNOWN_FORMAT';
}
/** V2 render input from a V1 input object (same keys + source_version). */
export function renderInputV2<T extends { readonly format: string }>(v1: T, sourceVersion: string): Omit<T, 'format'> & { format: typeof RENDER_INPUT_FORMAT_V2; source_version: string | null } {
  const extra: { format: typeof RENDER_INPUT_FORMAT_V2; source_version: string | null } = { format: RENDER_INPUT_FORMAT_V2, source_version: sourceVersion ? sourceVersion : null };
  const out: Omit<T, 'format'> & { format: typeof RENDER_INPUT_FORMAT_V2; source_version: string | null } = Object.assign({}, v1, extra);
  return out;
}

// ------------------------------------------------------------------ source + template versions
/**
 * source_version: produced by the SOURCE ADAPTER (agent B) from ONE consistent snapshot of every row it read for this
 * PO (PO, lines, warehouses, SKU details, templates, series). It must be deterministic for the same rows at the same
 * row versions (no clock, no txid), and must change when any of those rows changes. '' = the adapter gave none
 * (fixtures, legacy). template_key / template_version: from the core's template selection (decimal text of the core's
 * numeric template_version). All three are pinned at the first RENDER_PENDING, stored in the registry row
 * (jobs.po_document_job.source_version / template_key / template_version) and copied into every receipt.
 */
export const SOURCE_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._:+=-]{0,199}$/;
export type SourceSnapshotKind = 'REPEATABLE_READ_READ_ONLY' | 'SINGLE_STATEMENT' | 'FIXTURE';
export const SOURCE_SNAPSHOT_KINDS: ReadonlyArray<SourceSnapshotKind> = Object.freeze(['REPEATABLE_READ_READ_ONLY', 'SINGLE_STATEMENT', 'FIXTURE'] as const);
export interface SourceSnapshotMeta {
  readonly source_version: string;
  readonly snapshot_kind: SourceSnapshotKind;
}
/** validation of a SourceSnapshot's meta part (the tables are validated by the core) -> error code or '' */
export function sourceSnapshotMetaError(v: unknown): string {
  if (!v || typeof v !== 'object') return 'SOURCE_SNAPSHOT_INVALID: not an object';
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(v));
  if (!o['tables'] || typeof o['tables'] !== 'object' || Array.isArray(o['tables'])) return 'SOURCE_SNAPSHOT_INVALID: tables';
  const sv = o['source_version'];
  if (typeof sv !== 'string' || !SOURCE_VERSION_RE.test(sv)) return 'SOURCE_SNAPSHOT_INVALID: source_version';
  const k = o['snapshot_kind'];
  if (typeof k !== 'string' || !SOURCE_SNAPSHOT_KINDS.some((x) => x === k)) return 'SOURCE_SNAPSHOT_INVALID: snapshot_kind';
  return '';
}

// ------------------------------------------------------------------ record + receipt
export interface Artifact { readonly document_id: string; readonly render_key: string; readonly file_name: string; readonly [k: string]: unknown; }
export interface JobReceipt {
  request_id: string; command: string; purchase_order_id: string | number; state: JobState; terminal: boolean; reason: string;
  request_fingerprint: string; request_digest: string; source_checksum: string; render_digest: string; document_id: string; file_name: string;
  render_key: string; attempt_count: number; version: number; needs_decision: boolean;
  /** V2 additions (absent in receipts written under V1; readers use publicOutcomeOf on state + reason then) */
  public_outcome?: PublicOutcome;
  contract_version?: string; render_input_format?: string; source_version?: string; template_key?: string; template_version?: string;
  [k: string]: unknown;
}
/** One registry row per request_id. version = CAS counter (the registry sets it), fence = lease token of the writer. */
export interface JobRecord {
  format: typeof RECORD_FORMAT;
  request_id: string; command: string; purchase_order_id: string | number;
  /** LEGACY CS label of the request canonical (32-bit; a label only) */
  request_fingerprint: string;
  /** 'sha256:' + hex over the request canonical */
  request_digest: string;
  /** full typed canonical text of the request; compared in full for same-id / different-content refusal */
  request_canonical: string;
  state: JobState | ''; reason: string; version: number; fence: number;
  /** LEGACY 32-bit CS source checksum (compatibility only) */
  pinned_source_checksum: string;
  /** 'sha256:' render digest pinned at the first render intent: the safety comparison */
  pinned_render_digest: string;
  render_key: string; file_name: string; artifact: Artifact | null; orphan_artifact: Artifact | null; receipt: JobReceipt | null;
  attempts: JobAttempt[]; history: JobHistoryEntry[]; last_write_id?: string;
  /** V2 (optional so V1 records still type; the jobs always write them): '' / absent = legacy V1 */
  contract_version?: string;
  /** format of pinned_render_digest; '' with a pinned digest = V1 (legacy rule) */
  render_input_format?: string;
  source_version?: string; template_key?: string; template_version?: string;
}

// ------------------------------------------------------------------ outward outcome (separate from stored state)
/**
 * What a caller is told happened. The stored state stays the engine's vocabulary; REUSE_EXISTING is stored as
 * state REFUSED + reason J6_REUSED_EXISTING for compatibility with C's terminal states (internal only) and is told as
 * REUSED. NONE is for a query of a request that has no job.
 */
export type PublicOutcome = 'RENDERED' | 'REUSED' | 'REFUSED' | 'PENDING_OR_HOLD' | 'NONE';
export const PUBLIC_OUTCOMES: ReadonlyArray<PublicOutcome> = Object.freeze(['RENDERED', 'REUSED', 'REFUSED', 'PENDING_OR_HOLD', 'NONE'] as const);
/** responses that refuse the call itself, whatever state the stored record is in. For the ENGINE refusals (content
 *  mismatch, illegal transition, the regenerate validation answers) nothing was done for this call. The uniform DENY
 *  reasons (JOB_ACTOR_DENIED here, REGENERATE_DENIED / HOLD_ACTION_DENIED by refused: true) make NO such claim: a DENY
 *  may withhold an effect that was already committed (effect_disclosure NOT_DISCLOSED, P2-SVC-ATOMIC-GATE round d). */
export const REFUSAL_REASONS = Object.freeze([
  'JOB_REQUEST_ID_CONTENT_MISMATCH', 'JOB_ACTOR_DENIED', 'JOB_ILLEGAL_TRANSITION',
  'REGENERATE_DENIED', 'REGENERATE_REQUEST_INVALID', 'REGENERATE_REQUEST_ID_ALREADY_USED', 'REGENERATE_COMMAND_REF_OR_REQUEST_REUSED'
] as const);
export const REUSE_REASON = 'J6_REUSED_EXISTING';
/**
 * The mapping table (first matching row wins). Tested row by row in ts/test/job.test.ts "contract: public outcome" and
 * against the cjs copy.
 *   1. reason in REFUSAL_REASONS, or refused === true          -> REFUSED
 *   2. state DONE                                                -> RENDERED   (incl. adopted after lookup, and replays)
 *   3. state REFUSED and reason J6_REUSED_EXISTING               -> REUSED     (stored REFUSED is internal compatibility)
 *   4. state REFUSED                                             -> REFUSED
 *   5. state HOLD_UNKNOWN / HOLD_ORPHAN_DRIFT                    -> PENDING_OR_HOLD (needs_decision)
 *   6. state RESERVED / RENDER_PENDING / RETRYABLE / UNKNOWN     -> PENDING_OR_HOLD
 *   7. state NONE and reason ''                                  -> NONE       (query: no such job)
 *   8. anything else (NONE + lease busy, unreadable, corrupt)    -> PENDING_OR_HOLD (never RENDERED / REUSED)
 */
export function publicOutcomeOf(state: unknown, reason: unknown, refused?: unknown): PublicOutcome {
  const s = typeof state === 'string' ? state : '', r = typeof reason === 'string' ? reason : '';
  if (refused === true || REFUSAL_REASONS.some((x) => x === r)) return 'REFUSED';
  if (s === 'DONE') return 'RENDERED';
  if (s === 'REFUSED') return r === REUSE_REASON ? 'REUSED' : 'REFUSED';
  if (s === 'NONE' && r === '') return 'NONE';
  return 'PENDING_OR_HOLD';
}
/** returns a copy of a job / service response with public_outcome set from its own state + reason + refused. */
export function withPublicOutcome<T extends object>(resp: T): T & { public_outcome: PublicOutcome } {
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(resp));
  return Object.assign({}, resp, { public_outcome: publicOutcomeOf(o['state'], o['reason'], o['refused']) });
}

// ------------------------------------------------------------------ public service response (P2-SVC-ATOMIC-GATE)
/**
 * The ONLY keys the public service (persist/src/service.ts) may return, besides its own uniform DENY (DENY_KEYS there).
 * Everything the internal machines answer goes through publicProjection(): unknown keys are dropped, values are
 * type-checked, public_outcome is recomputed. Engine diagnostics such as recorded_fingerprint, presented_fingerprint,
 * policy_reason, detail, request_canonical, history, artifact objects or fences are NOT in any list.
 *
 * A REFUSED answer (public outcome REFUSED) carries ONLY PUBLIC_REFUSAL_KEYS: no document id, file name, render key,
 * digest, receipt field, attempt, owner request id or cause - whatever record the engine had in hand.
 * Other answers carry PUBLIC_RESPONSE_KEYS (receipt fields of the caller's own, authorized request; J6 links to other
 * requests of the SAME purchase order; recovery hints) and `attempts` projected to PUBLIC_ATTEMPT_KEYS.
 */
export const PUBLIC_REFUSAL_KEYS: ReadonlyArray<string> = Object.freeze([
  'state', 'reason', 'refused', 'request_id', 'writes', 'render_called', 'terminal', 'replay', 'j6', 'regenerate_command_ref', 'public_outcome',
  'effect_disclosure', 'request_bound'
]);
export const PUBLIC_RESPONSE_KEYS: ReadonlyArray<string> = Object.freeze([
  'state', 'reason', 'refused', 'request_id', 'writes', 'render_called', 'terminal', 'replay', 'j6', 'regenerate_command_ref', 'public_outcome',
  'effect_disclosure', 'request_bound',
  'command', 'purchase_order_id', 'version', 'needs_decision', 'fenced_out',
  'document_id', 'file_name', 'render_key', 'render_digest', 'request_digest', 'request_fingerprint', 'source_checksum', 'attempt_count',
  'contract_version', 'render_input_format', 'source_version', 'template_key', 'template_version',
  'j6_mode', 'j6_content_digest', 'reused', 'reused_from_request_id', 'owner_request_id', 'owner_state', 'j6_owner_request_id',
  'next', 'cause', 'definite', 'orphan_possible', 'retry_after_ms', 'lookup', 'attempts',
  // round 2026-12-18 e (Owner 3A): recovery class of a non-refusal answer (recoveryClassOf)
  'recovery'
]);
export const PUBLIC_ATTEMPT_KEYS: ReadonlyArray<string> = Object.freeze(['attempt_no', 'outcome', 'phase', 'started_at', 'closed_at']);
/** keys that must never appear in any public answer (documentation + the race suite's key walk) */
export const PUBLIC_FORBIDDEN_KEYS: ReadonlyArray<string> = Object.freeze([
  'recorded_fingerprint', 'presented_fingerprint', 'policy_reason', 'detail', 'request_canonical', 'history', 'artifact', 'orphan_artifact',
  'fence', 'last_write_id', 'pinned_render_digest', 'pinned_source_checksum', 'error', 'worker_id', 'actor_id', 'took_over'
]);
/**
 * Side-effect truthfulness (P2-SVC-ATOMIC-GATE, round 2026-12-18 d).
 *   * The uniform DENY is ONE fixed body for every cause, before or after any effect:
 *       { decision: 'DENY', state: DENY_STATE, reason, refused: true, request_id, effect_disclosure: 'NOT_DISCLOSED', public_outcome: 'REFUSED' }
 *     It carries NO writes / render_called / document field: it neither confirms nor denies an effect. A caller must not
 *     read it as "nothing was written, safe to create again"; only the SAME request_id (query / replay by an authorized
 *     caller) settles what happened. The true outcome is kept internally (persist 0018 jobs.po_service_call_effect).
 *   * effect_disclosure on other answers: 'UNKNOWN' = the service itself does not know whether the call's effects were
 *     committed (the machine threw, or a step after the gate failed); state UNKNOWN, public outcome PENDING_OR_HOLD,
 *     next QUERY_SAME_REQUEST_ID.
 *   * writes (when present) counts job-registry writes the ENGINE reports for this call. It never covers the request
 *     binding, the regenerate command row or the internal effect journal; request_bound: true says the request_id is
 *     now (or already was) bound to the named PO, so it cannot be reused for another PO.
 */
export const EFFECT_NOT_DISCLOSED = 'NOT_DISCLOSED';
export const EFFECT_UNKNOWN = 'UNKNOWN';
export const DENY_STATE = 'NOT_DISCLOSED';
export const PUBLIC_DENY_KEYS: ReadonlyArray<string> = Object.freeze(['decision', 'state', 'reason', 'refused', 'request_id', 'effect_disclosure', 'public_outcome']);
const CODE_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
type PublicScalar = string | number | boolean | null;
function publicScalar(v: unknown): PublicScalar | undefined {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return undefined;
}
/**
 * Validated whitelist projection of an engine / service answer. Returns null when the value is not an object with a
 * string `state` (the caller then answers its uniform DENY / an error, never the raw value). Pure; no I/O.
 */
export function publicProjection(resp: unknown): Record<string, unknown> | null {
  if (!resp || typeof resp !== 'object' || Array.isArray(resp)) return null;
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(resp));
  if (typeof o['state'] !== 'string') return null;
  const outcome = publicOutcomeOf(o['state'], o['reason'], o['refused']);
  const keys = outcome === 'REFUSED' ? PUBLIC_REFUSAL_KEYS : PUBLIC_RESPONSE_KEYS;
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (k === 'public_outcome' || !Object.prototype.hasOwnProperty.call(o, k)) continue;
    if (k === 'attempts') {
      const arr = o[k];
      if (!Array.isArray(arr)) continue;
      out[k] = arr.filter((x) => !!x && typeof x === 'object' && !Array.isArray(x)).map((x) => {
        const a: Record<string, unknown> = Object.fromEntries(Object.entries(x));
        const p: Record<string, unknown> = {};
        for (const ak of PUBLIC_ATTEMPT_KEYS) { const v = publicScalar(a[ak]); if (v !== undefined && Object.prototype.hasOwnProperty.call(a, ak)) p[ak] = v; }
        return p;
      });
      continue;
    }
    const v = publicScalar(o[k]);
    if (v === undefined) continue;
    if (k === 'cause' && !(typeof v === 'string' && CODE_RE.test(v))) continue;
    out[k] = v;
  }
  out['public_outcome'] = outcome;
  return out;
}

// ------------------------------------------------------------------ J6 policy (Owner decision 2A, OD-20261218-02)
/**
 * Same PO + same content, a NEW request_id: the decided policy is REUSE_EXISTING (Owner decision 2A, OD-20261218-02,
 * doc 22 D-U15, anchor du-15). It is the formal behaviour and the only default of the public service.
 *   * Reuse needs a VERIFIABLY successful artifact: a settled success receipt (job DONE + command receipt COMMITTED),
 *     a matching content fingerprint (PO + render digest of the claim) and the caller's authorization on that PO.
 *     Anything less (owner unknown, open, failed or not verifiable) is NOT reused (3A: query the owner request, a named
 *     person resolves it; never an automatic regeneration under a new id).
 *   * Reuse is NOT a re-send of e-mail, NOT a re-issue of the PO and NOT another deduction: it writes no outbox event,
 *     renders nothing and only answers the existing artifact. Different content is not the same artifact.
 *   * A deliberate re-generation is the SEPARATE explicit regenerate command (re-checks authorization, source version
 *     and content).
 * REFUSE_DUPLICATE is kept ONLY as a compatibility / negative-test mode: it is never the default and the service refuses
 * it unless the identity adapter is the SYNTHETIC test adapter (J6_COMPAT_AUTHORITY), so it cannot be selected on a
 * formal (public) path.
 */
export type J6Mode = 'REUSE_EXISTING' | 'REFUSE_DUPLICATE';
/** every mode value the code still understands (the formal one first); NOT a list of business choices */
export const J6_MODES: ReadonlyArray<J6Mode> = Object.freeze(['REUSE_EXISTING', 'REFUSE_DUPLICATE'] as const);
/** the decided policy (2A) and the default of the public service */
export const J6_FORMAL_MODE: J6Mode = 'REUSE_EXISTING';
/** compatibility / negative-test modes: refused on any non-synthetic (formal) path */
export const J6_COMPAT_MODES: ReadonlyArray<J6Mode> = Object.freeze(['REFUSE_DUPLICATE'] as const);
/** the only adapter authority that may carry a compatibility mode (ts/src/policy.ts SYNTHETIC_AUTHORITY) */
export const J6_COMPAT_AUTHORITY = 'SYNTHETIC_NOT_FORMAL_AUTHORIZATION';
/** where the decision is recorded */
export const J6_POLICY_REF = 'OD-20261218-02 (2A REUSE_EXISTING), doc 22 D-U15 #du-15';
/**
 * Resolves the service's J6 mode. undefined -> the formal mode. A compatibility mode only with an adapter whose own
 * `authority` is J6_COMPAT_AUTHORITY. Returns the mode or an error code (never throws; pure).
 */
export function resolveJ6Mode(requested: unknown, adapterAuthority: unknown): { readonly ok: true; readonly mode: J6Mode; readonly formal: boolean } | { readonly ok: false; readonly code: 'J6_MODE_INVALID' | 'J6_MODE_NOT_FORMAL' } {
  if (requested === undefined) return { ok: true, mode: J6_FORMAL_MODE, formal: true };
  const m = J6_MODES.find((x) => x === requested);
  if (m === undefined) return { ok: false, code: 'J6_MODE_INVALID' };
  if (m === J6_FORMAL_MODE) return { ok: true, mode: m, formal: true };
  if (J6_COMPAT_MODES.indexOf(m) >= 0 && adapterAuthority === J6_COMPAT_AUTHORITY) return { ok: true, mode: m, formal: false };
  return { ok: false, code: 'J6_MODE_NOT_FORMAL' };
}

// ------------------------------------------------------------------ recovery classes (Owner decision 3A, OD-20261218-03)
/**
 * What the caller may do next, derived from the PUBLIC answer only (never from internal data). Three outcome states
 * stay distinct (3A):
 *   KNOWN_SUCCESS                       public RENDERED / REUSED: the artifact exists and its receipt is settled.
 *   PROVEN_NOT_EXECUTED_RETRY_SAME_ID   stored state RETRYABLE: every attempt of this request was closed with a
 *                                       definite zero-render proof (error before render, render rejected, zero write
 *                                       confirmed by lookup, or a J6 duplicate that did not render). Retry with the
 *                                       SAME request_id only.
 *   UNKNOWN_QUERY_SAME_ID               genuinely unknown (service outcome unknown, open / pending, unreadable):
 *                                       query the SAME request_id; never a new id, never a regeneration.
 *   HOLD_QUERY_SAME_ID_NAMED_MANUAL_RESOLUTION
 *                                       HOLD_UNKNOWN / HOLD_ORPHAN_DRIFT (also genuinely unknown): query the SAME
 *                                       request_id, its receipt and artifact; only a NAMED, authorised person may
 *                                       resolve it. That entry is DEFAULT-DENY until identity and roles exist.
 * Refusals and the uniform DENY carry no recovery class (a DENY discloses nothing; only the same request_id, queried by
 * an authorized caller, settles what happened).
 */
export type RecoveryClass = 'KNOWN_SUCCESS' | 'PROVEN_NOT_EXECUTED_RETRY_SAME_ID' | 'UNKNOWN_QUERY_SAME_ID' | 'HOLD_QUERY_SAME_ID_NAMED_MANUAL_RESOLUTION';
export const RECOVERY_CLASSES: ReadonlyArray<RecoveryClass> = Object.freeze(['KNOWN_SUCCESS', 'PROVEN_NOT_EXECUTED_RETRY_SAME_ID', 'UNKNOWN_QUERY_SAME_ID', 'HOLD_QUERY_SAME_ID_NAMED_MANUAL_RESOLUTION'] as const);
/** the three outcome states of 3A (a HOLD is genuinely unknown) */
export type OutcomeKnowledge = 'KNOWN_SUCCESS' | 'PROVEN_NOT_EXECUTED' | 'UNKNOWN';
/** recovery class of a public answer (state + reason + refused), or null for a refusal / DENY. Pure. */
export function recoveryClassOf(state: unknown, reason: unknown, refused?: unknown): RecoveryClass | null {
  const po = publicOutcomeOf(state, reason, refused);
  if (po === 'REFUSED' || po === 'NONE') return null;
  if (po === 'RENDERED' || po === 'REUSED') return 'KNOWN_SUCCESS';
  const s = typeof state === 'string' ? state : '';
  if (s === 'RETRYABLE') return 'PROVEN_NOT_EXECUTED_RETRY_SAME_ID';
  if (s === 'HOLD_UNKNOWN' || s === 'HOLD_ORPHAN_DRIFT') return 'HOLD_QUERY_SAME_ID_NAMED_MANUAL_RESOLUTION';
  return 'UNKNOWN_QUERY_SAME_ID';
}
export function outcomeKnowledgeOf(c: RecoveryClass): OutcomeKnowledge {
  return c === 'KNOWN_SUCCESS' ? 'KNOWN_SUCCESS' : c === 'PROVEN_NOT_EXECUTED_RETRY_SAME_ID' ? 'PROVEN_NOT_EXECUTED' : 'UNKNOWN';
}
/** `next` hints the service uses for 2A / 3A answers (public, scalar) */
export const NEXT_QUERY_SAME_REQUEST_ID = 'QUERY_SAME_REQUEST_ID';
export const NEXT_NAMED_MANUAL_RESOLUTION = 'QUERY_SAME_REQUEST_ID_THEN_NAMED_MANUAL_RESOLUTION';
export const NEXT_QUERY_OWNER_REQUEST_ID = 'QUERY_OWNER_REQUEST_ID';
export const NEXT_QUERY_OWNER_NAMED_MANUAL_RESOLUTION = 'QUERY_OWNER_REQUEST_ID_THEN_NAMED_MANUAL_RESOLUTION';
/** round 2026-12-18 f (P2-GATE-COMMIT): a PROVEN-not-executed answer (state RETRYABLE) says: re-send the SAME request_id */
export const NEXT_RETRY_SAME_REQUEST_ID = 'RETRY_SAME_REQUEST_ID';
/** round f: the service gate authorized and bound the request, its COMMIT failed and the commit log says ABORTED: nothing
 *  of the gate persisted and the machine was not called (state RETRYABLE, writes 0, request_bound false) */
export const GATE_COMMIT_ROLLED_BACK = 'GATE_COMMIT_ROLLED_BACK';
/** round f: internal_cause prefix of an effect-journal row whose gate COMMIT failed but whose grant stood */
export const GATE_COMMIT_FAILED_NOTE = 'GATE_COMMIT_FAILED';
/**
 * Manual resolution of a HOLD / UNKNOWN (3A): a NAMED, authorised person resolves it after querying the original
 * request_id, its receipt and artifact. Identity and roles are not implemented and 3A designates no role, so the entry
 * is DEFAULT-DENY for everyone (synthetic actors included), audited, and opens nothing. The decision vocabulary below
 * is the interface; no decision is executed.
 */
export const MANUAL_RESOLUTION_DECISIONS = Object.freeze(['ADOPT_EXISTING_ARTIFACT', 'CONFIRM_NOT_EXECUTED', 'KEEP_HOLD'] as const);
export const MANUAL_RESOLUTION_REFUSAL_REASON = 'HOLD_RESOLUTION_OWNER_PENDING';
export const MANUAL_RESOLUTION_AUDIT_CODE = 'PO_DOCUMENT_MANUAL_RESOLUTION_DEFAULT_DENY';
export const MANUAL_RESOLUTION_ACTION = 'PO_DOCUMENT_MANUAL_RESOLUTION';

// ------------------------------------------------------------------ outbox payload (PO_DOCUMENT_GENERATED)
/** The event the registry writes in the SAME transaction as a DONE job (pg_store writeTxn), delivered by C's outbox
 *  worker (persist/src/outbox_worker.ts, 0012) at least once; the sink effect is idempotent on event_id.
 *  Row: outbox.outbox_events event_type = PO_DOCUMENT_GENERATED, aggregate_type = 'purchase_order',
 *  aggregate_id = purchase_order_id (text), dedupe_key = 'PO_DOCUMENT_GENERATED:' + request_id. */
export const OUTBOX_EVENT_PO_DOCUMENT_GENERATED = 'PO_DOCUMENT_GENERATED';
export interface PoDocumentGeneratedPayload {
  request_id: string;
  /** text form of the PO id (the number form is in the job row's purchase_order_id_kind) */
  purchase_order_id: string;
  document_id: string;
  render_key: string;
  /** 'sha256:' + 64 hex: the pinned render digest */
  render_digest: string;
  /** artifact adapter label (LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE locally), 'UNSPECIFIED' when the artifact has none */
  adapter: string;
  /** V2 fields: null for a job row created under V1 (contract_version NULL); the pins are those of the job row */
  contract_version: string | null;
  render_input_format: string | null;
  source_version: string | null;
  template_key: string | null;
  template_version: string | null;
}
export const OUTBOX_PAYLOAD_KEYS: ReadonlyArray<string> = Object.freeze(['request_id', 'purchase_order_id', 'document_id', 'render_key', 'render_digest', 'adapter',
  'contract_version', 'render_input_format', 'source_version', 'template_key', 'template_version']);
/** '' when the value meets the payload contract, else the first problem. A payload whose contract_version is V2 must
 *  carry a V2 render_input_format, a valid source_version and both template pins; extra keys are refused (closed shape). */
export function outboxPayloadError(v: unknown): string {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'payload not an object';
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(v));
  for (const k of Object.keys(o)) if (OUTBOX_PAYLOAD_KEYS.indexOf(k) < 0) return 'unexpected key ' + k;
  for (const k of ['request_id', 'purchase_order_id', 'document_id', 'render_key', 'render_digest', 'adapter']) {
    if (typeof o[k] !== 'string' || o[k] === '') return k + ' must be a non-empty string';
  }
  if (!REQUEST_ID_RE.test(String(o['request_id']))) return 'request_id format';
  if (!RENDER_KEY_RE.test(String(o['render_key']))) return 'render_key format';
  if (!DIGEST_RE.test(String(o['render_digest']))) return 'render_digest format';
  for (const k of ['contract_version', 'render_input_format', 'source_version', 'template_key', 'template_version']) {
    if (!(o[k] === null || (typeof o[k] === 'string' && o[k] !== ''))) return k + ' must be null or a non-empty string';
  }
  const cv = o['contract_version'];
  if (cv === null) return '';
  if (!PO_JOB_CONTRACT_VERSIONS.some((x) => x === cv)) return 'contract_version unknown ' + String(cv);
  if (cv === PO_JOB_CONTRACT_VERSION) {
    if (o['render_input_format'] !== RENDER_INPUT_FORMAT_V2) return 'V2 payload needs render_input_format ' + RENDER_INPUT_FORMAT_V2;
    if (typeof o['source_version'] !== 'string' || !SOURCE_VERSION_RE.test(o['source_version'])) return 'V2 payload needs a valid source_version';
    if (typeof o['template_key'] !== 'string' || typeof o['template_version'] !== 'string') return 'V2 payload needs template_key and template_version';
  }
  return '';
}
