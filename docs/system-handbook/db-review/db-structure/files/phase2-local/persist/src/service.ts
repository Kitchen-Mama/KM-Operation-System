// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// PUBLIC persistent PO document job service (the only public entry to the job; the cjs / ts machines are internal).
//
// P2-INTEGRATION-04 (agent D, 2026-12-18 b): every public entry is DEFAULT DENY.
//   * Every method (run = generate, query, regenerate, resolveHold) needs a TRUSTED ctx and an injected policy:
//       - the actor comes ONLY from the injected IdentityAdapter (identity.authenticate(ctx.credential)); an `actor` /
//         `actor_id` object handed in by the caller is ignored (kept in ServiceCtx for type compatibility only);
//       - no ctx, no worker_id, no credential, no identity adapter, an unknown / revoked credential, no policy, a policy
//         that throws or answers anything but an explicit { effect: 'ALLOW' } => DENY.
//   * Every call re-authorizes. A replay (same request_id), a retry of a RETRYABLE / HOLD_UNKNOWN job and the J6
//     duplicate settlement are calls like any other: the original request's authorization is never reused.
//   * The resource identity used for the decision (PO company + warehouse) is resolved INSIDE the service from
//     core.purchase_orders (never from the request body), freshly on every call.
//   * ONE uniform DENY shape per operation (DENY_KEYS), identical for an existing and a non-existent PO / request /
//     record, and for every internal cause: no receipt, document id, attempt, render_key, digest, state or policy
//     reason. The cause goes only to the optional onDecision audit hook.
//   * regenerate() needs PO_DOCUMENT_REGENERATE AND PO_DOCUMENT_GENERATE on the PO (a regenerate is a generate).
//   * resolveHold() is the 3A named manual-resolution entry (policy decided, OD-20261218-03); the resolver ROLE is not
//     designated, so it is default-deny: asked of the policy (PO_DOCUMENT_HOLD_RESOLVE) and, even on ALLOW, executes
//     nothing (HOLD_RESOLUTION_OWNER_PENDING); every call is audited. C's delivery requeue function has NO path through
//     this service.
//   SYNTHETIC adapters for tests: ts/src/policy.ts (createSyntheticIdentity / createSyntheticScopedPolicy). No formal
//   role, no role default and no Live gate is defined or changed here.
//
// P2-SVC-ATOMIC-GATE (agent A, round 2026-12-18 c): authorization and the request_id -> PO binding are ONE transaction.
//   Counterexample this closes (round c ROUND/A/logs/01-*): the former authorizePo + guardExistingId ran BEFORE the
//   machine's first write; a second PO could take the same request_id in between, and the machine then answered about
//   that other PO's record (JOB_REQUEST_ID_CONTENT_MISMATCH + its recorded_fingerprint and state).
//   * GATE (store.gate.run, one READ COMMITTED transaction on this service's own DB session):
//       generate / regenerate / replay: read the PO scope FOR SHARE (no CAS can move the PO until COMMIT) -> policy
//       decision on that scope -> jobs.po_request_bind(request_id, PO) (persist 0016, compare-or-refuse) -> COMMIT.
//       query / HOLD: read the binding -> the bound PO's scope FOR SHARE -> policy decision -> COMMIT.
//     A request_id bound to ANOTHER PO: that PO is authorized too, inside the same transaction; DENY -> the uniform
//     DENY; ALLOW -> a refusal JOB_REQUEST_ID_CONTENT_MISMATCH without any engine data (the machine is not called).
//     The DB enforces the binding again on the machine's own first write (0016 triggers on the job row and the
//     regenerate command: REQUEST_BINDING_MISMATCH), so even an internal caller cannot link the id to another PO.
//   * WHERE AUTHORIZATION TAKES EFFECT:
//       - generate / regenerate / replay: INSIDE the gate transaction (decision on the share-locked scope, then bind,
//         then COMMIT). A role revocation that lands after that decision does not stop the call in flight
//         (point-in-time authorization, as Z09). After the machine, the resource is checked again: an answer about
//         another request / PO is DENY; a PO whose scope row changed meanwhile (sys_row_version / company / warehouse)
//         is RE-AUTHORIZED with its fresh scope and the CURRENT policy, and a DENY there withholds the answer (uniform
//         DENY) - the effect itself may already be committed (it was authorized when it started).
//       - query / HOLD: inside the gate transaction AND again after the read (always, with fresh scope and current
//         policy): a revocation or scope change that lands mid-flight withholds the answer.
//   * Every non-DENY answer is the contract projection publicProjection (contract.ts): whitelisted keys, checked
//     scalar values, public_outcome recomputed; a refusal carries PUBLIC_REFUSAL_KEYS only. A machine-level
//     JOB_ACTOR_DENIED is answered as the uniform DENY.
//   * testOnlyBarrier: a test-only injection seam (GatePoint), inert unless a test passes it. No fixed delay is used
//     anywhere; timing differences between DENY causes are a measured residual (ROUND/A README), not removed here.
//
// P2-SVC-ATOMIC-GATE side-effect truthfulness (agent A, round 2026-12-18 d). Counterexample this closes (round d
//   ROUND/A/logs/01-counterexample-before): the scope moved after the gate, the machine committed the document (job DONE,
//   outbox event, binding), and the answer was the uniform DENY with writes:0 / render_called:false - a false claim,
//   locked in by race RC06(d/e) asserting that exact body.
//   * The uniform DENY no longer says anything about effects: { decision, state: 'NOT_DISCLOSED', reason, refused,
//     request_id, effect_disclosure: 'NOT_DISCLOSED', public_outcome } (contract.ts PUBLIC_DENY_KEYS). The same bytes
//     for a pre-denial (nothing ran, gate rolled back) and a post-run suppression (effects committed, hidden).
//   * The TRUE outcome of every writing call that passed the gate (generate / replay / regenerate) is journaled in
//     jobs.po_service_call_effect (persist 0018, append-only, internal; no public read path): binding CREATED /
//     EXISTING, regenerate command, machine NOT_CALLED / RETURNED / THREW, registry + outbox + artifact-index snapshot
//     right after the gate and right before the answer, and what the caller was told (DISCLOSED / WITHHELD_DENY /
//     OUTCOME_UNKNOWN). Best effort: a failed journal write never changes the answer (onEffect reports persisted:false).
//   * A machine that throws (or any step after the gate that fails with an unknown outcome) is no longer an escaping
//     exception: the caller is re-checked (same rule as a normal answer) and then gets either the uniform DENY or
//     { state: 'UNKNOWN', reason: 'SERVICE_OUTCOME_UNKNOWN', effect_disclosure: 'UNKNOWN', next: 'QUERY_SAME_REQUEST_ID' }.
//   * INPUT FREEZE: every public entry takes a deep structured copy of the request at entry, before the first await,
//     and freezes it; the machine gets its own unfrozen copy of that snapshot. A caller mutating its object (or a getter
//     answering differently later) after the call started changes nothing; an uncloneable request (Proxy, function) is
//     a pre-gate DENY. ctx, the command ref and query options are read once, synchronously, at entry.
//   No Owner role, no revocation policy and no HTTP entry is added here.
//
// J6 = Owner decision 2A (OD-20261218-02, doc 22 D-U15 #du-15): REUSE_EXISTING is the DECIDED policy and the formal
// default (agent J, round 2026-12-18 e). The registry (pg_store) inserts C's jobs.po_document_content_claim (PO + render
// digest, generation 1 = FIRST) in the SAME transaction as the request's first RENDER_PENDING write; a second request_id
// for the same PO content version can never render (T06.31). The machine reports that as JOB_REGISTRY_WRITE_FAILED /
// cause J6_CONTENT_CLAIMED and this layer settles the duplicate under the PO lease:
//       owner DONE and VERIFIABLE -> duplicate REFUSED (stored) / public REUSED, reason J6_REUSED_EXISTING: the owner's
//                                    document and receipt identity; no render, no outbox event, no e-mail, no PO
//                                    re-issue, no deduction. Verifiable = pg_store reuseVerdict: job DONE + DONE
//                                    receipt + COMMITTED command receipt + same content digest + claim + artifact index.
//       owner DONE, NOT verifiable -> duplicate REFUSED reason J6_OWNER_NOT_VERIFIABLE (never reused; 3A: query the
//                                    owner request, a named person resolves it).
//       owner open / RETRYABLE / HOLD_UNKNOWN -> duplicate RETRYABLE reason J6_CONTENT_IN_FLIGHT, next = query the owner
//                                    request (+ named manual resolution when the owner is on HOLD). Nothing rendered.
//       owner REFUSED / HOLD_ORPHAN_DRIFT -> duplicate REFUSED reason J6_CLAIM_OWNER_NOT_DONE.
//     REFUSE_DUPLICATE (duplicate -> REFUSED J6_DUPLICATE_CONTENT_REFUSED) is a COMPATIBILITY / NEGATIVE-TEST mode only:
//     the constructor accepts it only with the SYNTHETIC identity adapter (contract.ts resolveJ6Mode); a formal path
//     cannot select it, and an omitted mode is REUSE_EXISTING.
//   * A deliberate re-render is the SEPARATE command regenerate(request, ctx, command_ref): a NEW request_id + an
//     explicit command row (0009) + REGENERATE and GENERATE rights re-checked in the gate; the machine takes a fresh
//     source snapshot, re-checks the caller's expected_source_checksum, the source version is re-verified inside the pin
//     transaction (SOURCE_VERSION_DRIFT) and the content digest is recomputed (changed content = a new FIRST claim).
//     3A: a regenerate whose previous generation of the same PO + content is unsettled (open / RETRYABLE /
//     HOLD_UNKNOWN) is refused at the claim (no render) and answered like an in-flight duplicate.
//
// Owner decision 3A (OD-20261218-03), round 2026-12-18 e:
//   * every non-DENY answer carries `recovery` (contract.ts recoveryClassOf): KNOWN_SUCCESS / PROVEN_NOT_EXECUTED_
//     RETRY_SAME_ID / UNKNOWN_QUERY_SAME_ID / HOLD_QUERY_SAME_ID_NAMED_MANUAL_RESOLUTION; a HOLD answer's `next` is
//     QUERY_SAME_REQUEST_ID_THEN_NAMED_MANUAL_RESOLUTION. The service never issues a new request id itself.
//   * resolveHold() is the named manual-resolution entry. Identity / roles are not implemented and 3A names no role, so
//     it is DEFAULT-DENY for everyone: policy DENY -> uniform DENY; even a policy ALLOW -> refusal
//     HOLD_RESOLUTION_OWNER_PENDING with nothing executed. EVERY call (any stage) appends one audit.audit_log row
//     (PO_DOCUMENT_MANUAL_RESOLUTION_DEFAULT_DENY, pg_store manualResolution); the row is not a job-registry write.
//
// P2-GATE-COMMIT (agent E, round 2026-12-18 f). Counterexample this closes (static, ROUND/E/DESIGN.md section 1): a gate
//   transaction that AUTHORIZED the caller and bound the request_id but whose COMMIT did not answer success (refused,
//   answer lost, session dropped during COMMIT) was caught as a generic gate error and answered the uniform DENY - an
//   authorized caller was told "denied", nothing said "query / re-run the SAME request_id", nothing internal recorded
//   whether the binding had persisted, and an unresolved commit could be read as "refused, start again".
//   * pg_store resolves the failed COMMIT from the server's commit log (pg_xact_status of the transaction's own xid):
//     COMMITTED / ABORTED / NO_WRITE / UNRESOLVED (GateCommitError).
//   * writing gate (generate / regenerate / replay):
//       binding EXISTING (it was committed before this call), or COMMITTED, or NO_WRITE -> the grant stands: the call
//         continues exactly as after a normal COMMIT; the effect journal row carries the resolution in internal_cause;
//       binding CREATED + ABORTED -> PROVEN not executed: nothing of the gate persisted and the machine was not called;
//         re-checked like any answer, then state RETRYABLE, reason GATE_COMMIT_ROLLED_BACK, writes 0, render_called
//         false, request_bound false, recovery PROVEN_NOT_EXECUTED_RETRY_SAME_ID (the SAME request_id; never a new one);
//       UNRESOLVED -> re-checked, then UNKNOWN / SERVICE_OUTCOME_UNKNOWN / effect_disclosure UNKNOWN / next
//         QUERY_SAME_REQUEST_ID (no writes / render_called claim).
//   * lookup gate (query / HOLD): it writes nothing, so its grant stands whatever the resolution.
//   * every gate COMMIT failure ATTEMPTS one audit.audit_log row (PO_SERVICE_GATE_COMMIT_FAILED: resolution, xid, binding
//     intent, what was answered). BEST EFFORT, NOT GUARANTEED: a missing adapter or a failed insert leaves no row and
//     never changes the answer. No 0018 row for a gate that did not commit (its binding column cannot say "unknown";
//     0018 rows stay "calls whose gate committed").
//   * round g (A2): the audit attempt is observable through the optional onGateCommitAudit hook (persisted, audit_id,
//     record_error GATE_COMMIT_AUDIT_MISSING / GATE_COMMIT_AUDIT_NO_ID / the error code). The pg_store gate fault seam
//     is armed only by createPgJobStore({ testOnlyGateFaults: true }); otherwise gate.faults is frozen and ignored.
//   * round h (E): the audit attempt is BOUNDED (gateCommitAuditTimeoutMs, default 5000 ms). A record() that has not
//     settled by then is reported record_error GATE_COMMIT_AUDIT_TIMEOUT, persistence UNCONFIRMED, alarm true, and the
//     answer goes out unchanged; the late result is swallowed (still best effort; the committed truth is never changed).
//   * round i (E1): the 0018 effect-journal steps (before / after snapshot, watermark, record) are BOUNDED too
//     (effectJournalTimeoutMs, default 5000 ms per step). A record() that times out, loses its answer, errors or answers
//     no id triggers a RE-CHECK of the journal by request_id above the watermark (pg_store effects.mark / lookup, on an
//     independent session): onEffect then reports persistence PERSISTED (this call's row found) / NOT_PERSISTED (the
//     server refused the statement AND no row) / UNCONFIRMED (anything else) + alarm + recheck. A write that may have
//     committed, or may still commit, is never reported as "no row". The answer is unchanged in every case.
//
// Contract V2 (agent A, P2-INTEGRATION-01): every answer carries public_outcome (RENDERED | REUSED | REFUSED |
//   PENDING_OR_HOLD | NONE). REUSE_EXISTING is STORED as state REFUSED + reason J6_REUSED_EXISTING and answered REUSED.
import type { PgJobStore, PoScopeRow, GateTxn, EffectSnapshot, EffectBinding, EffectRegenerate, EffectMachine, EffectDisclosure, CallEffectRecord, GateCommitResolution, GateCommitAuditEntry } from './pg_store.ts';
import { COMMAND, GateCommitError } from './pg_store.ts';
import type { CallEffectRow } from './pg_store.ts';
import { PgError } from './pg_session.ts';
import { PersistError, PO_JOB_CONTRACT_VERSION, isOpenAttempt, withPublicOutcome, pinnedRenderInputFormat, resolveJ6Mode, recoveryClassOf, J6_POLICY_REF } from './contract.ts';
import type { J6Mode, JobRecord, JobReceipt, JobState, Actor, PolicyDecision } from './contract.ts';
import {
  publicProjection, PUBLIC_DENY_KEYS, DENY_STATE, EFFECT_NOT_DISCLOSED, EFFECT_UNKNOWN, NEXT_NAMED_MANUAL_RESOLUTION, NEXT_QUERY_OWNER_REQUEST_ID,
  NEXT_QUERY_OWNER_NAMED_MANUAL_RESOLUTION, MANUAL_RESOLUTION_REFUSAL_REASON, NEXT_QUERY_SAME_REQUEST_ID, NEXT_RETRY_SAME_REQUEST_ID, GATE_COMMIT_ROLLED_BACK,
  GATE_COMMIT_FAILED_NOTE
} from '../../contract/contract.ts';
import type { ServicePolicy, ServiceAction, IdentityAdapter, PolicyScope, ScopedPolicyResource } from '../../ts/src/policy.ts';

/**
 * Caller context. TRUSTED part: `credential`, resolved by the injected IdentityAdapter. `worker_id` labels the
 * process (lease owner / attempt worker). `actor` / `actor_id` are IGNORED (kept so older ctx types still compile).
 */
export interface ServiceCtx { readonly worker_id: string; readonly credential?: unknown; readonly actor?: Actor | null | undefined; readonly actor_id?: string; }
/** What the INTERNAL machines receive: the authenticated actor and the scope the service resolved. */
export interface MachineCtx { readonly worker_id: string; readonly actor: Actor; readonly actor_id: string; readonly scope: PolicyScope; }
export interface MachineLike {
  run(request: unknown, ctx: MachineCtx): Promise<unknown>;
  query(requestId: string, opt?: { probe?: boolean }, ctx?: MachineCtx): Promise<unknown>;
}
export type ServiceResponse = Record<string, unknown> & { state: string; reason: string; public_outcome?: string };

export type ServiceOp = 'GENERATE' | 'QUERY' | 'REGENERATE' | 'HOLD_RESOLVE';
/** where an authorization decision was taken (audit only): before any DB access, inside the gate transaction, after
 *  the gate but before the machine, after the machine (re-check) */
export type AuthzStage = 'PRE_GATE' | 'GATE' | 'AFTER_GATE' | 'AFTER_MACHINE';
/** internal audit record (never returned to the caller) */
export interface AuthzAuditEntry {
  readonly op: ServiceOp; readonly effect: 'ALLOW' | 'DENY'; readonly cause: string; readonly request_id: string;
  readonly actor_id: string; readonly action: ServiceAction | ''; readonly rule_id: string; readonly stage: AuthzStage;
}
/** internal effect journal entry as handed to the optional onEffect hook (never returned to the caller).
 *  `persisted` is true ONLY when the row is confirmed (record() answered its id, or the re-check found exactly this
 *  call's row); persisted:false is NOT a claim that no row exists - read `persistence` for that. */
export type EffectJournalEntry = CallEffectRecord & {
  readonly persisted: boolean; readonly effect_id: number | null; readonly record_error: string;
  /** round i (E1): PERSISTED (id answered, or re-check FOUND exactly this call's row); ABSENT (no record adapter: no row
   *  can exist); NOT_PERSISTED (record() was REFUSED by the server with a statement error AND the re-check found no row);
   *  UNCONFIRMED (anything else: timeout, lost answer, no id, re-check failed / ambiguous / unavailable: a row may exist
   *  now or land later). Never reported as "0 rows written" unless NOT_PERSISTED or ABSENT. */
  readonly persistence: EffectJournalPersistence;
  /** round i (E1): true whenever record() did not answer an id normally (even if the re-check then found the row) */
  readonly alarm: boolean;
  /** round i (E1): what the re-check of the journal by request_id found (NOT_NEEDED when record() answered an id) */
  readonly recheck: EffectJournalRecheck;
  /** round i (E1): the effect_id watermark read before record() (null: not read); an operator re-checks rows above it */
  readonly mark: number | null;
  /** round i (E1): how long the answer waited for the journal tail (after snapshot + mark + record + re-check) */
  readonly waited_ms: number;
  /** round i (E1): snapshot reads (before / after) that did not settle within the bound (recorded as null) */
  readonly snapshot_timeouts: number;
};
export type EffectJournalPersistence = 'PERSISTED' | 'ABSENT' | 'NOT_PERSISTED' | 'UNCONFIRMED';
export type EffectJournalRecheck = 'NOT_NEEDED' | 'FOUND' | 'NOT_FOUND' | 'AMBIGUOUS' | 'FAILED' | 'TIMEOUT' | 'UNAVAILABLE';
/** round g (A2): one gate COMMIT failure audit attempt as handed to the optional onGateCommitAudit hook (internal only) */
export type GateCommitAuditReport = GateCommitAuditEntry & {
  readonly persisted: boolean; readonly audit_id: number | null; readonly record_error: string;
  /** round h (E): PERSISTED (an audit id came back), ABSENT (no adapter: no row can exist), UNCONFIRMED (record() threw,
   *  answered no id, or did not settle within the bound: a row may or may not exist; a late settle is NOT reported) */
  readonly persistence: GateCommitAuditPersistence;
  /** round h (E): true whenever persistence is not PERSISTED - the alarm an operator rule keys on */
  readonly alarm: boolean;
  /** round h (E): how long the answer waited for record() (bounded by gateCommitAuditTimeoutMs) */
  readonly waited_ms: number;
};
export type GateCommitAuditPersistence = 'PERSISTED' | 'ABSENT' | 'UNCONFIRMED';
/** record_error when the store has no gateCommitAudit adapter / when record() answered no integer id */
export const GATE_COMMIT_AUDIT_MISSING = 'GATE_COMMIT_AUDIT_MISSING';
export const GATE_COMMIT_AUDIT_NO_ID = 'GATE_COMMIT_AUDIT_NO_ID';
/** round h (E): record_error when record() did not settle within gateCommitAuditTimeoutMs (the answer did not wait longer) */
export const GATE_COMMIT_AUDIT_TIMEOUT = 'GATE_COMMIT_AUDIT_TIMEOUT';
/** round h (E): default / limits of the bound on one gate COMMIT audit attempt */
const GATE_COMMIT_AUDIT_TIMEOUT_DEFAULT_MS = 5000, GATE_COMMIT_AUDIT_TIMEOUT_MAX_MS = 60000;
const AUDIT_TIMED_OUT: unique symbol = Symbol('GATE_COMMIT_AUDIT_TIMED_OUT');
/** round i (E1): default / limits of the bound on EACH effect-journal step (snapshot, mark, record, re-check) */
const EFFECT_JOURNAL_TIMEOUT_DEFAULT_MS = 5000, EFFECT_JOURNAL_TIMEOUT_MAX_MS = 60000;
/** round i (E1): record_error values of the effect journal (internal hook only; data, not exported) */
const EFFECT_JOURNAL_MISSING = 'EFFECT_JOURNAL_MISSING', EFFECT_JOURNAL_TIMEOUT = 'EFFECT_JOURNAL_TIMEOUT', EFFECT_JOURNAL_NO_ID = 'EFFECT_JOURNAL_NO_ID';
/** round i (E1): one bounded wait: the value, the error, or TIMEOUT (the work is left running; its late result or
 *  rejection is swallowed and changes nothing) */
type Settled<T> = { readonly k: 'OK'; readonly v: T } | { readonly k: 'ERR'; readonly e: unknown } | { readonly k: 'TIMEOUT' };
const STEP_TIMED_OUT: unique symbol = Symbol('EFFECT_JOURNAL_STEP_TIMED_OUT');
async function within<T>(start: () => Promise<T> | T, ms: number): Promise<Settled<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt: Promise<T>;
  try { attempt = Promise.resolve(start()); } catch (e) { attempt = Promise.reject(e); }
  const settled: Promise<Settled<T>> = attempt.then((v): Settled<T> => ({ k: 'OK', v }), (e: unknown): Settled<T> => ({ k: 'ERR', e }));
  const bound = new Promise<typeof STEP_TIMED_OUT>((res) => { timer = setTimeout(() => { res(STEP_TIMED_OUT); }, ms); });
  try {
    const r = await Promise.race([settled, bound]);
    return r === STEP_TIMED_OUT ? { k: 'TIMEOUT' } : r;
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
/** round i (E1): the server REFUSED the single autocommit INSERT with a statement-level error (data / integrity /
 *  syntax-or-permission / PL/pgSQL raise / serialization): that statement cannot have committed. Anything else (lost
 *  session, client timeout, a non-PG error from a custom adapter) is NOT proof of "no row". */
const definiteRefusal = (e: unknown): boolean => e instanceof PgError && /^(22|23|42|P0|40)[0-9A-Z]{3}$/.test(e.sqlstate);
/** round i (E1): the journal's record_error: the adapter error's own stable code when it has one (PgError: the raised KM
 *  code or PG_<sqlstate>; PG_SESSION_LOST; a PersistError code), else the generic errCode */
const journalErr = (e: unknown): string => {
  const c = e !== null && typeof e === 'object' ? (e as { code?: unknown }).code : undefined;
  return typeof c === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(c) ? c : (errCode(e) || 'error');
};
/** points of the test-only barrier seam (in call order) */
export type GatePoint = 'GATE_DECIDED' | 'GATE_BOUND_BEFORE_COMMIT' | 'AFTER_GATE_BEFORE_MACHINE' | 'AFTER_MACHINE_BEFORE_RECHECK';
export type TestOnlyBarrier = (point: GatePoint, info: { readonly op: ServiceOp; readonly request_id: string }) => Promise<void> | void;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TERMINAL: ReadonlyArray<string> = ['DONE', 'REFUSED', 'HOLD_ORPHAN_DRIFT'];

/** The public method names of a service object (enumerated by persist/tests/authz_service.test.cjs). */
export const SERVICE_METHODS = Object.freeze(['run', 'query', 'regenerate', 'resolveHold'] as const);
/** Keys of the ONE uniform DENY answer, in order (contract.ts PUBLIC_DENY_KEYS). No effect claim is among them. */
export const DENY_KEYS = PUBLIC_DENY_KEYS;
const DENY_REASON: Readonly<Record<ServiceOp, string>> = Object.freeze({
  GENERATE: 'JOB_ACTOR_DENIED', QUERY: 'JOB_ACTOR_DENIED', REGENERATE: 'REGENERATE_DENIED', HOLD_RESOLVE: 'HOLD_ACTION_DENIED'
});

function asResp(v: unknown): ServiceResponse {
  if (!v || typeof v !== 'object') return { state: 'UNKNOWN', reason: 'MACHINE_RESPONSE_INVALID' };
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(v));
  return { ...o, state: String(o['state'] ?? 'UNKNOWN'), reason: String(o['reason'] ?? '') };
}
function ownEntries(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v)) : null;
}
function poOf(v: unknown): string | null {
  if (typeof v === 'string' && ID_RE.test(v)) return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}
const errCode = (e: unknown): string => (e instanceof PersistError ? e.code : e instanceof Error ? e.message.slice(0, 120) : 'error');

/** deep freeze (objects and arrays; the value is a structured clone, so it has no accessors, prototypes or cycles of
 *  foreign objects left to worry about) */
function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    const vals: unknown[] = Object.values(v);
    for (const x of vals) deepFreeze(x);
  }
  return v;
}
/** INPUT FREEZE: the request as it was when the call started (deep copy, frozen), or not cloneable */
type InputSnapshot = { readonly ok: true; readonly value: unknown } | { readonly ok: false };
function snapshotInput(v: unknown): InputSnapshot {
  if (v === null || typeof v !== 'object') return { ok: true, value: v };
  try { return { ok: true, value: deepFreeze(structuredClone(v)) }; } catch { return { ok: false }; }
}

/** the uniform DENY: constant per operation apart from the well-formed request id; claims nothing about effects */
function denied(op: ServiceOp, requestId: unknown): ServiceResponse {
  return {
    decision: 'DENY', state: DENY_STATE, reason: DENY_REASON[op], refused: true,
    request_id: typeof requestId === 'string' && ID_RE.test(requestId) ? requestId : '',
    effect_disclosure: EFFECT_NOT_DISCLOSED, public_outcome: 'REFUSED'
  };
}
/**
 * contract projection of an engine answer (never the raw object). A non-refusal answer gets its 3A recovery class; a
 * HOLD answer's next step is "query the same request_id, then a named manual resolution" (never a new request id).
 */
function projected(r: ServiceResponse): ServiceResponse {
  const p = publicProjection(r);
  if (!p) return { state: 'UNKNOWN', reason: 'MACHINE_RESPONSE_INVALID', effect_disclosure: EFFECT_UNKNOWN, public_outcome: 'PENDING_OR_HOLD', recovery: 'UNKNOWN_QUERY_SAME_ID', next: 'QUERY_SAME_REQUEST_ID' };
  const out: ServiceResponse = { ...p, state: String(p['state']), reason: typeof p['reason'] === 'string' ? p['reason'] : '' };
  const rc = recoveryClassOf(out.state, out.reason, out['refused']);
  if (rc !== null) {
    out['recovery'] = rc;
    if (rc === 'HOLD_QUERY_SAME_ID_NAMED_MANUAL_RESOLUTION') out['next'] = NEXT_NAMED_MANUAL_RESOLUTION;
  }
  return out;
}

/** the grant a gate transaction answered (only a grant commits) */
function isGranted(v: unknown): v is Granted {
  const o = ownEntries(v);
  return !!o && typeof o['po'] === 'string' && (o['binding'] === 'CREATED' || o['binding'] === 'EXISTING') && !!ownEntries(o['row']) && !!ownEntries(o['scope']);
}
const blankToNull = (s: string | null): string | null => (s === null || s.trim() === '' ? null : s);
const scopeOfRow = (r: PoScopeRow): PolicyScope => ({ company_id: blankToNull(r.company), warehouse_id: blankToNull(r.warehouse_id) });
const sameRow = (a: PoScopeRow, b: PoScopeRow): boolean => a.found === b.found && a.version === b.version && a.company === b.company && a.warehouse_id === b.warehouse_id;

/** what the gate granted: the PO the request is bound to, the scope row the decision was made on, and whether the
 *  committed gate transaction CREATED the binding (generate / regenerate) or found it (query / HOLD: always EXISTING) */
interface Granted { readonly po: string; readonly row: PoScopeRow; readonly scope: PolicyScope; readonly binding: EffectBinding; }
type GateOut = { readonly granted: Granted } | { readonly cause: string } | { readonly mismatch: true } | { readonly answer: ServiceResponse };
/** the gate decided ALLOW (granted) but its COMMIT did not answer success; resolution from pg_store GateCommitError */
interface CommitFailed { readonly granted: Granted; readonly resolution: GateCommitResolution; readonly xid: string | null; readonly commit_error: string; }
type GateRaw = GateOut | { readonly commitFailed: CommitFailed };

/** one writing call that passed the gate: what it has done so far (journaled before the answer) */
interface CallTrack {
  readonly op: 'GENERATE' | 'REGENERATE'; readonly rid: string; readonly g: Granted; readonly actor_id: string; readonly worker_id: string;
  regen: EffectRegenerate; machine: EffectMachine; before: EffectSnapshot | null;
  /** round f: set when the gate's COMMIT failed and the grant stood (resolution), carried into internal_cause */
  gate_note: string;
  /** round i (E1): snapshot reads of this call that did not settle within the bound */
  snap_timeouts: number;
}

export interface ServiceOptions<C extends ServiceCtx = ServiceCtx> {
  machine: MachineLike;
  store: PgJobStore;
  /** Owner 2A: omitted = REUSE_EXISTING (the decided policy). REFUSE_DUPLICATE is a compatibility / negative-test mode,
   *  accepted only together with the SYNTHETIC identity adapter (contract.ts resolveJ6Mode); anything else throws. */
  j6Mode?: J6Mode;
  /** REQUIRED for every public call; absent => every call is DENIED */
  policy?: ServicePolicy;
  /** REQUIRED for every public call (trusted identity); absent => every call is DENIED */
  identity?: IdentityAdapter;
  /** optional internal audit hook (receives the DENY cause; its errors are swallowed) */
  onDecision?: (e: AuthzAuditEntry) => void;
  /** optional internal hook: every effect journal entry, with persisted:false when the 0018 insert failed (errors swallowed) */
  onEffect?: (e: EffectJournalEntry) => void;
  /** round g (A2): optional internal hook, called once per gate COMMIT failure audit ATTEMPT with persisted:false and
   *  record_error when the audit row was NOT written (adapter missing, insert failed, no id). The observable signal for
   *  an alert; errors swallowed; never changes the answer. */
  onGateCommitAudit?: (e: GateCommitAuditReport) => void;
  /** round h (E): the most one gate COMMIT audit attempt may delay the answer (ms; integer 1..60000, default 5000; any
   *  other value -> the default). A record() that has not settled by then is reported GATE_COMMIT_AUDIT_TIMEOUT /
   *  UNCONFIRMED / alarm and left running; its late result or rejection is swallowed and changes nothing. */
  gateCommitAuditTimeoutMs?: number;
  /** round i (E1): the most EACH effect-journal step (before / after snapshot, watermark, record, re-check) may delay the
   *  answer (ms; integer 1..60000, default 5000; any other value -> the default). The journal never changes the answer;
   *  a step that has not settled by then is left running and its late result is swallowed. Worst case per writing
   *  call: 5 x the bound. */
  effectJournalTimeoutMs?: number;
  leaseTtlMs?: number;
  /** TEST-ONLY injection seam: awaited at each GatePoint. Inert (never called) unless a test passes it; a barrier that
   *  throws makes the call DENY (inside the gate the transaction rolls back). Never set outside tests. */
  testOnlyBarrier?: TestOnlyBarrier;
}

export function createPersistentJobService<C extends ServiceCtx = ServiceCtx>(o: ServiceOptions<C>) {
  // the identity adapter's OWN `authority` (the synthetic test adapter says SYNTHETIC_NOT_FORMAL_AUTHORIZATION)
  const jm = resolveJ6Mode(o.j6Mode, ownEntries(o.identity)?.['authority']);
  if (!jm.ok) {
    throw new Error(jm.code === 'J6_MODE_INVALID'
      ? 'J6_MODE_INVALID: omit j6Mode (formal policy REUSE_EXISTING, ' + J6_POLICY_REF + ')'
      : 'J6_MODE_NOT_FORMAL: REFUSE_DUPLICATE is a compatibility / negative-test mode only (synthetic identity adapter required); the formal policy is REUSE_EXISTING (' + J6_POLICY_REF + ')');
  }
  const j6Mode: J6Mode = jm.mode;
  if (!o.machine || typeof o.machine.run !== 'function' || typeof o.machine.query !== 'function') throw new Error('SERVICE_MACHINE_INVALID: run + query required');
  const S = o.store, ttl = o.leaseTtlMs ?? 60000;
  const policy = o.policy, identity = o.identity, barrier = o.testOnlyBarrier;
  const auditBoundMs = typeof o.gateCommitAuditTimeoutMs === 'number' && Number.isInteger(o.gateCommitAuditTimeoutMs) &&
    o.gateCommitAuditTimeoutMs >= 1 && o.gateCommitAuditTimeoutMs <= GATE_COMMIT_AUDIT_TIMEOUT_MAX_MS ? o.gateCommitAuditTimeoutMs : GATE_COMMIT_AUDIT_TIMEOUT_DEFAULT_MS;
  const journalBoundMs = typeof o.effectJournalTimeoutMs === 'number' && Number.isInteger(o.effectJournalTimeoutMs) &&
    o.effectJournalTimeoutMs >= 1 && o.effectJournalTimeoutMs <= EFFECT_JOURNAL_TIMEOUT_MAX_MS ? o.effectJournalTimeoutMs : EFFECT_JOURNAL_TIMEOUT_DEFAULT_MS;
  let seq = 0;

  function audit(op: ServiceOp, effect: 'ALLOW' | 'DENY', cause: string, requestId: unknown, actorId: string, action: ServiceAction | '', ruleId: string, stage: AuthzStage): void {
    if (!o.onDecision) return;
    try { o.onDecision(Object.freeze({ op, effect, cause, request_id: typeof requestId === 'string' ? requestId.slice(0, 128) : '', actor_id: actorId, action, rule_id: ruleId, stage })); } catch { /* audit must not change the answer */ }
  }
  function deny(op: ServiceOp, requestId: unknown, cause: string, stage: AuthzStage, actorId?: string, action?: ServiceAction): ServiceResponse {
    audit(op, 'DENY', cause, requestId, actorId ?? '', action ?? '', '', stage);
    return denied(op, requestId);
  }
  async function hold(point: GatePoint, op: ServiceOp, rid: string): Promise<void> {
    if (barrier) await barrier(point, Object.freeze({ op, request_id: rid }));
  }

  // ------------------------------------------------------------------ effect journal (persist 0018, internal only)
  /** round i (E1): BOUNDED (journalBoundMs). A read that throws or does not settle is null (= could not be read). */
  async function snap(rid: string, call?: CallTrack): Promise<EffectSnapshot | null> {
    if (!S.effects || typeof S.effects.snapshot !== 'function') return null;
    const fx = S.effects;
    const r = await within(() => fx.snapshot(rid), journalBoundMs);
    if (r.k === 'TIMEOUT' && call) call.snap_timeouts++;
    return r.k === 'OK' && r.v && typeof r.v === 'object' ? r.v : null;
  }
  function track(op: 'GENERATE' | 'REGENERATE', rid: string, g: Granted, p: { worker_id: string; actor: Actor }, regen: EffectRegenerate): CallTrack {
    return { op, rid, g, actor_id: p.actor.actor_id, worker_id: p.worker_id, regen, machine: 'NOT_CALLED', before: null, gate_note: '', snap_timeouts: 0 };
  }
  /** round i (E1): is this journal row exactly the row this call tried to write? (every content column record() writes) */
  const sameEffectRow = (row: CallEffectRow, rec: CallEffectRecord): boolean =>
    row.op === rec.op && row.purchase_order_id === rec.purchase_order_id && row.actor_id_claim === (rec.actor_id_claim || null) &&
    row.worker_id === rec.worker_id && row.binding === rec.binding && row.regenerate_command === rec.regenerate_command && row.machine === rec.machine &&
    row.disclosure === rec.disclosure && row.public_reason === rec.public_reason && row.internal_cause === rec.internal_cause.slice(0, 400);
  /**
   * journal the TRUE outcome of a call that passed the gate; never throws, never changes the answer.
   * round i (E1): every step is BOUNDED (an adapter that never settles cannot hold the answer). When record() does not
   * answer an id (timeout, lost answer, error, no id), the journal is RE-CHECKED by request_id above the watermark read
   * before the write: exactly this call's row -> PERSISTED; none, and the server refused the statement -> NOT_PERSISTED;
   * anything else -> UNCONFIRMED (+ alarm). A write that may have committed, or may still commit, is never reported as
   * "no row".
   */
  async function journal(call: CallTrack, disclosure: EffectDisclosure, publicReason: string, cause: string): Promise<void> {
    const t0 = Date.now();
    const after = await snap(call.rid, call);
    const rec: CallEffectRecord = {
      op: call.op, request_id: call.rid, purchase_order_id: call.g.po, actor_id_claim: call.actor_id, worker_id: call.worker_id,
      binding: call.g.binding, regenerate_command: call.regen, machine: call.machine, before: call.before, after,
      disclosure, public_reason: /^[A-Z][A-Z0-9_]{0,63}$/.test(publicReason) ? publicReason : 'UNCLASSIFIED_REASON', internal_cause: (call.gate_note ? call.gate_note + (cause ? ' | ' : '') : '').concat(cause).slice(0, 400)
    };
    let id: number | null = null, err = '', mark: number | null = null, refused = false, alarm = true;
    let persistence: EffectJournalPersistence = 'UNCONFIRMED', recheck: EffectJournalRecheck = 'NOT_NEEDED';
    const fx = S.effects;
    if (fx && typeof fx.record === 'function') {
      if (typeof fx.mark === 'function') {
        const mk = fx.mark.bind(fx);
        const m = await within(() => mk(call.rid), journalBoundMs);
        if (m.k === 'OK' && typeof m.v === 'number' && Number.isSafeInteger(m.v) && m.v >= 0) mark = m.v;
      }
      const w = await within(() => fx.record(rec), journalBoundMs);
      if (w.k === 'OK' && typeof w.v === 'number' && Number.isSafeInteger(w.v)) { id = w.v; persistence = 'PERSISTED'; alarm = false; }
      else {
        if (w.k === 'TIMEOUT') err = EFFECT_JOURNAL_TIMEOUT;
        else if (w.k === 'ERR') { err = journalErr(w.e); refused = definiteRefusal(w.e); }
        else err = EFFECT_JOURNAL_NO_ID;
        // the RE-CHECK: the journal by request_id, above the watermark (read only; never a second insert)
        if (typeof fx.lookup !== 'function') recheck = 'UNAVAILABLE';
        else {
          const lk = fx.lookup.bind(fx);
          const r = await within(() => lk(call.rid, mark ?? 0), journalBoundMs);
          if (r.k === 'TIMEOUT') recheck = 'TIMEOUT';
          else if (r.k === 'ERR' || !Array.isArray(r.v)) recheck = 'FAILED';
          else {
            const mine = (r.v as ReadonlyArray<CallEffectRow>).filter((x) => x && typeof x === 'object' && sameEffectRow(x, rec));
            if (mine.length === 0) recheck = 'NOT_FOUND';
            else if (mine.length === 1 && mark !== null && mine[0] !== undefined) { recheck = 'FOUND'; id = mine[0].effect_id; }
            else recheck = 'AMBIGUOUS';     // more than one identical row above the mark, or no mark: cannot attribute
          }
        }
        if (recheck === 'FOUND') persistence = 'PERSISTED';
        else if (recheck === 'NOT_FOUND' && refused) persistence = 'NOT_PERSISTED';
        else persistence = 'UNCONFIRMED';
      }
    } else { err = EFFECT_JOURNAL_MISSING; persistence = 'ABSENT'; }
    if (o.onEffect) {
      try {
        o.onEffect(Object.freeze({ ...rec, persisted: persistence === 'PERSISTED', effect_id: persistence === 'PERSISTED' ? id : null, record_error: err,
          persistence, alarm, recheck, mark, waited_ms: Date.now() - t0, snapshot_timeouts: call.snap_timeouts }));
      } catch { /* hook must not change the answer */ }
    }
  }
  /** a DENY after the gate committed: the answer withholds whatever happened; the journal keeps it */
  async function denyAfterGate(call: CallTrack | null, op: ServiceOp, rid: string, cause: string, stage: AuthzStage, actorId: string, action: ServiceAction): Promise<ServiceResponse> {
    const r = deny(op, rid, cause, stage, actorId, action);
    if (call) await journal(call, 'WITHHELD_DENY', r.reason, cause);
    return r;
  }

  /** trusted principal from ctx, or the DENY cause */
  function principal(ctx: unknown): { worker_id: string; actor: Actor } | string {
    const c = ownEntries(ctx);
    if (!c) return 'CTX_MISSING';
    const wid = c['worker_id'];
    if (typeof wid !== 'string' || !ID_RE.test(wid)) return 'CTX_WORKER_ID_INVALID';
    if (!identity || typeof identity.authenticate !== 'function') return 'IDENTITY_ADAPTER_MISSING';
    const cred = c['credential'];
    if (cred === undefined || cred === null || cred === '') return 'CTX_NO_CREDENTIAL';
    let a: Actor | null;
    try { a = identity.authenticate(cred); } catch { return 'IDENTITY_ERROR'; }
    if (!a || typeof a !== 'object' || a.authenticated !== true || typeof a.actor_id !== 'string' || !a.actor_id) return 'ACTOR_UNKNOWN';
    return { worker_id: wid, actor: a };
  }

  function decide(actor: Actor, action: ServiceAction, po: string, scope: PolicyScope): PolicyDecision {
    if (!policy || typeof policy.decide !== 'function') return { effect: 'DENY', reason: 'POLICY_MISSING_DEFAULT_DENY' };
    const res: ScopedPolicyResource = { purchase_order_id: po, company_id: scope.company_id, warehouse_id: scope.warehouse_id };
    let d: PolicyDecision;
    try { d = policy.decide(actor, action, res); } catch { return { effect: 'DENY', reason: 'POLICY_ERROR' }; }
    if (d && typeof d === 'object' && d.effect === 'ALLOW' && typeof d.rule_id === 'string') return d;
    return { effect: 'DENY', reason: d && typeof d === 'object' && d.effect === 'DENY' && typeof d.reason === 'string' ? d.reason : 'POLICY_INVALID_DECISION' };
  }
  /** every action ALLOWed on (po, row) -> null, else the DENY cause */
  function decideAll(op: ServiceOp, actor: Actor, actions: ReadonlyArray<ServiceAction>, po: string, row: PoScopeRow, requestId: string, stage: AuthzStage): string | null {
    for (const action of actions) {
      const d = decide(actor, action, po, scopeOfRow(row));
      if (d.effect !== 'ALLOW') return (row.found ? '' : 'PO_NOT_FOUND|') + action + ':' + d.reason;
      audit(op, 'ALLOW', action + (row.found ? '' : ' (PO not found)'), requestId, actor.actor_id, action, d.rule_id, stage);
    }
    return null;
  }

  /** a GateCommitError whose gate value is a grant -> its facts (only a grant ever commits); anything else -> null */
  function commitFailedOf(e: unknown): { readonly commitFailed: CommitFailed } | null {
    if (!(e instanceof GateCommitError)) return null;
    const v = ownEntries(e.value);
    const gr = v ? v['granted'] : undefined;
    if (!isGranted(gr)) return null;
    return { commitFailed: { granted: gr, resolution: e.resolution, xid: e.xid, commit_error: e.commit_error } };
  }
  /**
   * round f: one audit row ATTEMPTED per gate COMMIT failure. BEST EFFORT, NOT GUARANTEED: a missing adapter or a failed
   * insert leaves no row. round g (A2): the attempt's outcome is now observable through the optional onGateCommitAudit
   * hook (persisted / audit_id / record_error). Neither the audit nor the hook ever changes the answer, its state, its
   * reason or its next step (UNKNOWN stays UNKNOWN; nothing is re-sent, no id is made).
   */
  async function auditGateCommit(op: ServiceOp, actorId: string, rid: string, cf: CommitFailed, answered: string): Promise<void> {
    const entry: GateCommitAuditEntry = { op, request_id: rid, purchase_order_id: cf.granted.po, actor_id: actorId, resolution: cf.resolution,
      binding_intent: cf.granted.binding, xid: cf.xid, commit_error: cf.commit_error, answered };
    let id: number | null = null, err = '', persistence: GateCommitAuditPersistence = 'UNCONFIRMED';
    const t0 = Date.now();
    if (!S.gateCommitAudit || typeof S.gateCommitAudit.record !== 'function') { err = GATE_COMMIT_AUDIT_MISSING; persistence = 'ABSENT'; }
    else {
      // round h (E): BOUNDED wait. An adapter that never settles must not hold the answer: race it against the bound.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        let attempt: Promise<unknown>;
        try { attempt = Promise.resolve(S.gateCommitAudit.record(entry)); } catch (e) { attempt = Promise.reject(e); }
        attempt.catch(() => undefined);                                // a late rejection after the bound is never unhandled
        const bound = new Promise<typeof AUDIT_TIMED_OUT>((res) => { timer = setTimeout(() => { res(AUDIT_TIMED_OUT); }, auditBoundMs); });
        const r: unknown = await Promise.race([attempt, bound]);
        if (r === AUDIT_TIMED_OUT) err = GATE_COMMIT_AUDIT_TIMEOUT;
        else if (typeof r === 'number' && Number.isSafeInteger(r)) { id = r; persistence = 'PERSISTED'; } else err = GATE_COMMIT_AUDIT_NO_ID;
      } catch (e) { err = errCode(e) || 'error'; } /* the audit must not change the answer */
      finally { if (timer !== undefined) clearTimeout(timer); }
    }
    if (o.onGateCommitAudit) {
      try { o.onGateCommitAudit(Object.freeze({ ...entry, persisted: id !== null, audit_id: id, record_error: err, persistence, alarm: persistence !== 'PERSISTED', waited_ms: Date.now() - t0 })); } catch { /* the hook must not change the answer */ }
    }
  }
  /**
   * round f: a writing gate whose COMMIT failed. The grant stands when nothing can have been lost (binding committed
   * before this call, COMMITTED, NO_WRITE); a CREATED binding that ABORTED is PROVEN not executed; UNRESOLVED is UNKNOWN.
   * Both refusal-free answers are re-checked like any answer (a caller no longer authorized gets the uniform DENY).
   */
  async function settleGate(op: 'GENERATE' | 'REGENERATE', actor: Actor, acts: ReadonlyArray<ServiceAction>, rid: string, raw: GateRaw): Promise<{ readonly gate: GateOut; readonly note: string } | { readonly final: ServiceResponse }> {
    if (!('commitFailed' in raw)) return { gate: raw, note: '' };
    const cf = raw.commitFailed, gr = cf.granted, action = acts[0] ?? 'PO_DOCUMENT_GENERATE';
    const note = GATE_COMMIT_FAILED_NOTE + ' resolved ' + cf.resolution + ' binding ' + gr.binding;
    if (gr.binding === 'EXISTING' || cf.resolution === 'COMMITTED' || cf.resolution === 'NO_WRITE') {
      await auditGateCommit(op, actor.actor_id, rid, cf, 'PROCEEDED');
      return { gate: { granted: gr }, note };
    }
    const c = await recheck(op, actor, acts, rid, gr, null, true);
    if (c !== null) {
      await auditGateCommit(op, actor.actor_id, rid, cf, 'DENY');
      return { final: deny(op, rid, c + ' (after ' + note + ')', 'AFTER_GATE', actor.actor_id, action) };
    }
    if (cf.resolution === 'ABORTED') {
      // the gate transaction is in the commit log as aborted: its binding never persisted (it was CREATED by it, so the
      // id had no binding and therefore no job row before), and the machine was not called: proven not executed
      await auditGateCommit(op, actor.actor_id, rid, cf, 'PROVEN_NOT_EXECUTED');
      return { final: projected({ state: 'RETRYABLE', reason: GATE_COMMIT_ROLLED_BACK, request_id: rid, writes: 0, render_called: false, request_bound: false, terminal: false, next: NEXT_RETRY_SAME_REQUEST_ID }) };
    }
    await auditGateCommit(op, actor.actor_id, rid, cf, 'OUTCOME_UNKNOWN');
    return { final: projected({ state: 'UNKNOWN', reason: 'SERVICE_OUTCOME_UNKNOWN', request_id: rid, effect_disclosure: EFFECT_UNKNOWN, next: NEXT_QUERY_SAME_REQUEST_ID }) };
  }

  /**
   * GATE for generate / regenerate / replay: scope FOR SHARE -> decision -> [beforeBind validation] -> compare-or-refuse
   * bind -> COMMIT, all in ONE transaction. Any error is a DENY cause (the answer must not depend on what failed).
   * Every non-granted outcome ROLLS BACK (nothing persisted by this call); only `granted` commits.
   */
  async function gateBind(op: ServiceOp, actor: Actor, actions: ReadonlyArray<ServiceAction>, rid: string, po: string, beforeBind?: () => ServiceResponse | null): Promise<GateRaw> {
    try {
      return await S.gate.run<GateOut>(async (t: GateTxn) => {
        const row = await t.scopeForShare(po);
        const c1 = decideAll(op, actor, actions, po, row, rid, 'GATE');
        if (c1 !== null) return { commit: false, value: { cause: c1 } };
        await hold('GATE_DECIDED', op, rid);
        // authorized from here on: a validation answer may be specific (it reveals nothing the caller may not read)
        const early = beforeBind ? beforeBind() : null;
        if (early) return { commit: false, value: { answer: early } };
        const bound = await t.bind(rid, po, actor.actor_id);
        if (bound !== po) {
          // the request_id belongs to ANOTHER PO: authorize on it too, its scope share-locked in this same transaction
          const orow = await t.scopeForShare(bound);
          const c2 = decideAll(op, actor, actions, bound, orow, rid, 'GATE');
          if (c2 !== null) return { commit: false, value: { cause: 'REQUEST_ID_OF_OTHER_PO|' + c2 } };
          return { commit: false, value: { mismatch: true } };
        }
        const created = await t.bindingCreatedHere(rid);
        await hold('GATE_BOUND_BEFORE_COMMIT', op, rid);
        return { commit: true, value: { granted: { po, row, scope: scopeOfRow(row), binding: created ? 'CREATED' : 'EXISTING' } } };
      }, rid);
    } catch (e) { return commitFailedOf(e) ?? { cause: 'GATE_FAILED: ' + errCode(e) }; }
  }
  /** GATE for query / HOLD: binding -> bound PO's scope FOR SHARE -> decision (one transaction, nothing written) */
  async function gateLookup(op: ServiceOp, actor: Actor, actions: ReadonlyArray<ServiceAction>, rid: string): Promise<GateOut> {
    try {
      return await S.gate.run<GateOut>(async (t: GateTxn) => {
        const bound = await t.boundPo(rid);
        if (bound === null) return { commit: false, value: { cause: 'RECORD_NOT_FOUND' } };
        const row = await t.scopeForShare(bound);
        const c1 = decideAll(op, actor, actions, bound, row, rid, 'GATE');
        if (c1 !== null) return { commit: false, value: { cause: c1 } };
        await hold('GATE_DECIDED', op, rid);
        return { commit: true, value: { granted: { po: bound, row, scope: scopeOfRow(row), binding: 'EXISTING' } } };
      }, rid);
    } catch (e) {
      // the lookup gate wrote nothing: a failed COMMIT cannot have lost anything, its ALLOW stands (audited)
      const cf = commitFailedOf(e);
      if (cf) { await auditGateCommit(op, actor.actor_id, rid, cf.commitFailed, 'PROCEEDED'); return { granted: cf.commitFailed.granted }; }
      return { cause: 'GATE_FAILED: ' + errCode(e) };
    }
  }

  /**
   * After the machine: the answer must be about the granted request / PO; a changed scope row (or `always`) is
   * re-authorized with the fresh scope and the current policy. Returns null when the answer may be released.
   */
  async function recheck(op: ServiceOp, actor: Actor, actions: ReadonlyArray<ServiceAction>, rid: string, g: Granted, resp: Record<string, unknown> | null, always: boolean): Promise<string | null> {
    if (resp) {
      if (Object.prototype.hasOwnProperty.call(resp, 'request_id') && resp['request_id'] !== rid) return 'RESOURCE_MISMATCH_REQUEST_ID';
      if (Object.prototype.hasOwnProperty.call(resp, 'purchase_order_id') && String(resp['purchase_order_id']) !== g.po) return 'RESOURCE_MISMATCH_PURCHASE_ORDER';
    }
    let now: PoScopeRow;
    try { now = await S.gate.scope(g.po); } catch (e) { return 'RECHECK_SCOPE_UNREADABLE: ' + errCode(e); }
    const changed = !sameRow(g.row, now);
    if (!changed && !always) return null;
    const c = decideAll(op, actor, actions, g.po, now, rid, 'AFTER_MACHINE');
    return c === null ? null : (changed ? 'SCOPE_CHANGED_REAUTH_DENIED|' : 'REAUTH_DENIED|') + c;
  }
  /** common tail: barrier, machine-level DENY folding, recheck, projection, journal (writing calls) */
  async function release(op: ServiceOp, actor: Actor, actions: ReadonlyArray<ServiceAction>, rid: string, g: Granted, r: ServiceResponse, always: boolean, call: CallTrack | null): Promise<ServiceResponse> {
    const action = actions[0] ?? 'PO_DOCUMENT_GENERATE';
    try { await hold('AFTER_MACHINE_BEFORE_RECHECK', op, rid); } catch { return denyAfterGate(call, op, rid, 'TEST_BARRIER_ERROR', 'AFTER_MACHINE', actor.actor_id, action); }
    if (r.reason === 'JOB_ACTOR_DENIED') return denyAfterGate(call, op, rid, 'MACHINE_ACTOR_DENIED', 'AFTER_MACHINE', actor.actor_id, action);
    const c = await recheck(op, actor, actions, rid, g, ownEntries(r), always);
    if (c !== null) return denyAfterGate(call, op, rid, c, 'AFTER_MACHINE', actor.actor_id, action);
    const out = projected(r);
    if (call) await journal(call, 'DISCLOSED', out.reason, '');
    return out;
  }
  /**
   * The outcome of a call that passed the gate is UNKNOWN to the service (the machine threw, or a step after the gate
   * failed without a definite answer). The caller is re-checked exactly like a normal answer; an authorized caller is
   * told UNKNOWN (never "nothing happened") and to settle it with the SAME request_id.
   */
  async function unknownOutcome(op: ServiceOp, actor: Actor, actions: ReadonlyArray<ServiceAction>, rid: string, g: Granted, always: boolean, call: CallTrack | null, cause: string): Promise<ServiceResponse> {
    const action = actions[0] ?? 'PO_DOCUMENT_GENERATE';
    const c = await recheck(op, actor, actions, rid, g, null, always);
    if (c !== null) return denyAfterGate(call, op, rid, c + ' (after ' + cause + ')', 'AFTER_MACHINE', actor.actor_id, action);
    const out = projected({ state: 'UNKNOWN', reason: 'SERVICE_OUTCOME_UNKNOWN', request_id: rid, effect_disclosure: EFFECT_UNKNOWN, next: 'QUERY_SAME_REQUEST_ID' });
    if (call) await journal(call, 'OUTCOME_UNKNOWN', out.reason, cause);
    return out;
  }
  /** a request_id bound to another PO the caller may also act on: refused, nothing of the engine's record. The gate
   *  transaction ROLLED BACK and the machine was not called, so writes:0 / render_called:false are true here. */
  const idMismatch = (rid: string): ServiceResponse => projected({ state: 'NONE', reason: 'JOB_REQUEST_ID_CONTENT_MISMATCH', refused: true, request_id: rid, writes: 0, render_called: false });

  const machineCtx = (p: { worker_id: string; actor: Actor }, scope: PolicyScope): MachineCtx =>
    Object.freeze({ worker_id: p.worker_id, actor: p.actor, actor_id: p.actor.actor_id, scope });

  async function settleDuplicate(requestId: string, mctx: MachineCtx): Promise<ServiceResponse> {
    const cf = S.j6Conflict(requestId);
    if (!cf) return { state: 'RESERVED', reason: 'J6_CONFLICT_UNKNOWN_RETRY', request_id: requestId, render_called: false };
    const owner = await S.registry.get(cf.owner_request_id);
    const ownerState = owner ? String(owner.state) : 'NONE';
    const key = 'po:' + cf.purchase_order_id;
    const lease = await S.lease.acquire(key, mctx.worker_id, ttl);
    if (!lease.ok) return { state: 'RESERVED', reason: 'JOB_LEASE_BUSY', request_id: requestId, render_called: false, j6_owner_request_id: cf.owner_request_id };
    try {
      const rec = await S.registry.get(requestId);
      if (!rec) return { state: 'NONE', reason: 'J6_DUPLICATE_RECORD_MISSING', request_id: requestId, render_called: false };
      if (TERMINAL.indexOf(String(rec.state)) >= 0) return { ...(rec.receipt ?? {}), state: String(rec.state), reason: rec.reason, replay: true };
      if (rec.state !== 'RESERVED') return { state: String(rec.state), reason: 'J6_DUPLICATE_UNEXPECTED_STATE', request_id: requestId, render_called: false };
      let next: JobState, reason: string, extra: Record<string, unknown> = {};
      let pins = { render_input_format: '', source_version: '', template_key: '', template_version: '' };
      // 3A: the owner's outcome is open / unknown: this request did not render; the owner request is queried (and a
      // HOLD resolved by a named person); never an automatic regeneration under a new id
      const inFlightExtra = (): Record<string, unknown> => ({ owner_request_id: cf.owner_request_id, owner_state: ownerState,
        next: ownerState === 'HOLD_UNKNOWN' ? NEXT_QUERY_OWNER_NAMED_MANUAL_RESOLUTION : NEXT_QUERY_OWNER_REQUEST_ID });
      if (cf.regenerate === true) {
        // an explicit regenerate over an unsettled previous generation: never a reuse, never a render (pg_store refused it)
        next = 'RETRYABLE'; reason = 'J6_CONTENT_IN_FLIGHT'; extra = inFlightExtra();
      } else if (ownerState === 'DONE' && owner && j6Mode === 'REUSE_EXISTING') {
        // 2A: reuse ONLY a verifiably successful artifact of the SAME PO and content (pg_store reuseVerdict)
        let v: Awaited<ReturnType<PgJobStore['reuse']['verify']>>;
        try { v = S.reuse && typeof S.reuse.verify === 'function' ? await S.reuse.verify(cf.owner_request_id, cf.purchase_order_id, cf.content_digest_sha256) : { ok: false, cause: 'REUSE_VERIFIER_MISSING' }; }
        catch (e) { v = { ok: false, cause: 'REUSE_VERIFY_FAILED: ' + errCode(e) }; }
        if (v.ok && cf.purchase_order_id === String(rec.purchase_order_id)) {
          next = 'REFUSED'; reason = 'J6_REUSED_EXISTING';
          extra = { reused: true, reused_from_request_id: v.owner_request_id, document_id: v.document_id, file_name: v.file_name, render_digest: v.render_digest };
          const of = pinnedRenderInputFormat(owner);
          pins = { render_input_format: of === 'UNKNOWN_FORMAT' ? '' : of, source_version: owner.source_version || '', template_key: owner.template_key || '', template_version: owner.template_version || '' };
        } else {
          next = 'REFUSED'; reason = 'J6_OWNER_NOT_VERIFIABLE';
          extra = { duplicate_of_request_id: cf.owner_request_id, owner_state: ownerState, j6_verify_cause: v.ok ? 'OWNER_OTHER_PO' : v.cause };
        }
      } else if (ownerState === 'DONE' && owner) {
        // REFUSE_DUPLICATE: compatibility / negative-test mode only (resolveJ6Mode)
        next = 'REFUSED'; reason = 'J6_DUPLICATE_CONTENT_REFUSED'; extra = { duplicate_of_request_id: owner.request_id };
      } else if (ownerState === 'REFUSED' || ownerState === 'HOLD_ORPHAN_DRIFT') {
        next = 'REFUSED'; reason = 'J6_CLAIM_OWNER_NOT_DONE'; extra = { duplicate_of_request_id: cf.owner_request_id, owner_state: ownerState, next: 'EXPLICIT_REGENERATE_OR_OPERATOR' };
      } else {
        next = 'RETRYABLE'; reason = 'J6_CONTENT_IN_FLIGHT'; extra = inFlightExtra();
      }
      const d: JobRecord = structuredClone(rec);
      const la = d.attempts.length ? d.attempts[d.attempts.length - 1] : undefined;
      const now = S.clock.now();
      if (la && isOpenAttempt(la)) { la.outcome = reason; la.closed_at = now; la.closed_by = mctx.worker_id; la['j6_owner_request_id'] = cf.owner_request_id; }
      d.state = next; d.reason = reason; d.fence = lease.token;
      d.last_write_id = mctx.worker_id + '#' + lease.token + '#j6-' + (++seq);
      d.history.push({ from: String(rec.state), to: next, at: now, fence: lease.token, worker_id: mctx.worker_id, attempt_no: la ? la.attempt_no : 0, reason });
      if (next === 'REFUSED') {
        d.version = rec.version + 1;
        const receipt: JobReceipt = {
          request_id: d.request_id, command: d.command, purchase_order_id: d.purchase_order_id, state: next, terminal: true, reason,
          request_fingerprint: d.request_fingerprint, request_digest: d.request_digest, source_checksum: '', render_digest: '',
          document_id: '', file_name: '', render_key: '', attempt_count: d.attempts.length, version: d.version, needs_decision: false,
          j6_mode: j6Mode, j6_content_digest: 'sha256:' + cf.content_digest_sha256, ...extra,
          contract_version: d.contract_version || PO_JOB_CONTRACT_VERSION, ...pins
        };
        d.receipt = withPublicOutcome(receipt);
      }
      const w = await S.registry.put(requestId, d, { expect_version: rec.version, fence: lease.token });
      if (next === 'REFUSED' && w.receipt) return { ...w.receipt, state: 'REFUSED', reason, render_called: false };
      return { state: next, reason, request_id: requestId, render_called: false, terminal: false, version: w.version, ...extra };
    } catch (e) {
      const code = e instanceof PersistError ? e.code : 'J6_SETTLE_ERROR';
      return { state: 'UNKNOWN', reason: 'J6_SETTLE_FAILED', cause: code, request_id: requestId, render_called: false };
    } finally {
      try { await S.lease.release(key, lease.token); } catch { /* expires on its own */ }
    }
  }

  /** INTERNAL engine: machine run + J6 settlement. Only called after the gate granted (never exported). The request is
   *  the machine's OWN copy of the frozen entry snapshot (the caller's object is never handed on). */
  async function engineRun(snapshot: unknown, mctx: MachineCtx): Promise<ServiceResponse> {
    const r = asResp(await o.machine.run(structuredClone(snapshot), mctx));
    if (r.reason === 'JOB_REGISTRY_WRITE_FAILED' && r['cause'] === 'J6_CONTENT_CLAIMED' && typeof r['request_id'] === 'string') {
      const settled = await settleDuplicate(r['request_id'], mctx);
      return withPublicOutcome({ ...settled, j6: true });
    }
    return withPublicOutcome(r);
  }
  /** the machine stage of a writing call: barrier, machine, then release / unknown outcome */
  async function machineStage(call: CallTrack, actor: Actor, acts: ReadonlyArray<ServiceAction>, snapshot: unknown, mctx: MachineCtx, extra: Record<string, unknown>): Promise<ServiceResponse> {
    const action = acts[0] ?? 'PO_DOCUMENT_GENERATE';
    try { await hold('AFTER_GATE_BEFORE_MACHINE', call.op, call.rid); } catch { return denyAfterGate(call, call.op, call.rid, 'TEST_BARRIER_ERROR', 'AFTER_GATE', actor.actor_id, action); }
    let r: ServiceResponse;
    try { r = await engineRun(snapshot, mctx); call.machine = 'RETURNED'; } catch (e) {
      call.machine = 'THREW';
      return unknownOutcome(call.op, actor, acts, call.rid, call.g, false, call, 'MACHINE_THREW: ' + errCode(e));
    }
    return release(call.op, actor, acts, call.rid, call.g, { ...r, ...extra }, false, call);
  }

  /** PUBLIC generate (also the replay / retry entry: same request_id again). */
  async function run(request: unknown, ctx: C): Promise<ServiceResponse> {
    const input = snapshotInput(request);                  // INPUT FREEZE: before the first await
    const p = principal(ctx);
    const req = input.ok ? ownEntries(input.value) : null;
    const rid = req ? req['request_id'] : undefined;
    if (typeof p === 'string') return deny('GENERATE', rid, p, 'PRE_GATE');
    if (!input.ok) return deny('GENERATE', rid, 'REQUEST_NOT_CLONEABLE', 'PRE_GATE', p.actor.actor_id);
    const po = req ? poOf(req['purchase_order_id']) : null;
    if (typeof rid !== 'string' || !ID_RE.test(rid) || po === null) return deny('GENERATE', rid, 'REQUEST_SHAPE_INVALID', 'PRE_GATE', p.actor.actor_id);
    const acts: ReadonlyArray<ServiceAction> = ['PO_DOCUMENT_GENERATE'];
    const sg = await settleGate('GENERATE', p.actor, acts, rid, await gateBind('GENERATE', p.actor, acts, rid, po));
    if ('final' in sg) return sg.final;
    const g = sg.gate;
    if ('cause' in g) return deny('GENERATE', rid, g.cause, 'GATE', p.actor.actor_id, 'PO_DOCUMENT_GENERATE');
    if ('mismatch' in g) return idMismatch(rid);
    if ('answer' in g) return projected(g.answer);
    const call = track('GENERATE', rid, g.granted, p, 'NOT_APPLICABLE');
    call.gate_note = sg.note;
    call.before = await snap(rid, call);
    return machineStage(call, p.actor, acts, input.value, machineCtx(p, g.granted.scope), {});
  }

  /**
   * 2A: a REUSED request's answer is the receipt settled for it (the reused artifact id, file name, digest and the owner
   * request of the SAME PO). The machine's query rebuilds a receipt from the record's own artifact (none for a reuse),
   * so the reuse fields are taken from this request's OWN stored receipt; anything unreadable leaves the answer as is.
   */
  async function withStoredReuse(requestId: string, r: ServiceResponse): Promise<ServiceResponse> {
    let rc: Record<string, unknown> | null = null;
    try { const rec = await S.registry.get(requestId); rc = rec && rec.request_id === requestId ? ownEntries(rec.receipt) : null; } catch { return r; }
    if (!rc || rc['reason'] !== 'J6_REUSED_EXISTING' || rc['reused'] !== true) return r;
    const out: ServiceResponse = { ...r };
    for (const k of ['reused', 'reused_from_request_id', 'document_id', 'file_name', 'render_digest', 'j6_mode', 'j6_content_digest']) {
      const v = rc[k];
      if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
    }
    return out;
  }

  /** PUBLIC read-only status of one request (receipt + attempts). Uniform DENY for unknown and unauthorized ids. */
  async function query(requestId: unknown, ctx: C, opt?: { probe?: boolean }): Promise<ServiceResponse> {
    const probe = !!(opt && typeof opt === 'object' && opt.probe === true);   // read once, at entry
    const p = principal(ctx);
    if (typeof p === 'string') return deny('QUERY', requestId, p, 'PRE_GATE');
    if (typeof requestId !== 'string' || !ID_RE.test(requestId)) return deny('QUERY', requestId, 'REQUEST_ID_INVALID', 'PRE_GATE', p.actor.actor_id);
    const acts: ReadonlyArray<ServiceAction> = ['PO_DOCUMENT_QUERY'];
    const g = await gateLookup('QUERY', p.actor, acts, requestId);
    if (!('granted' in g)) return deny('QUERY', requestId, 'cause' in g ? g.cause : 'GATE_UNEXPECTED', 'GATE', p.actor.actor_id, 'PO_DOCUMENT_QUERY');
    try { await hold('AFTER_GATE_BEFORE_MACHINE', 'QUERY', requestId); } catch { return deny('QUERY', requestId, 'TEST_BARRIER_ERROR', 'AFTER_GATE', p.actor.actor_id, 'PO_DOCUMENT_QUERY'); }
    let r: ServiceResponse;
    try { r = withPublicOutcome(asResp(await o.machine.query(requestId, { probe }, machineCtx(p, g.granted.scope)))); } catch (e) {
      // a read wrote nothing; re-check like any answer, then a neutral "unavailable" (never a guess at the record)
      const c = await recheck('QUERY', p.actor, acts, requestId, g.granted, null, true);
      if (c !== null) return deny('QUERY', requestId, c + ' (after QUERY_THREW: ' + errCode(e) + ')', 'AFTER_MACHINE', p.actor.actor_id, 'PO_DOCUMENT_QUERY');
      return projected({ state: 'UNKNOWN', reason: 'QUERY_UNAVAILABLE', request_id: requestId, next: 'QUERY_SAME_REQUEST_ID' });
    }
    // bound but no job row yet (the bind committed, the first write did not): same uniform DENY as an unknown id
    if (r.state === 'NONE' && r.reason === '') return deny('QUERY', requestId, 'RECORD_NOT_FOUND', 'AFTER_MACHINE', p.actor.actor_id, 'PO_DOCUMENT_QUERY');
    if (r.state === 'REFUSED' && r.reason === 'J6_REUSED_EXISTING') r = await withStoredReuse(requestId, r);
    return release('QUERY', p.actor, acts, requestId, g.granted, r, true, null);
  }

  /** PUBLIC deliberate re-render: new request_id + command ref + REGENERATE and GENERATE rights on the PO. */
  async function regenerate(request: unknown, ctx: C, commandRef: unknown): Promise<ServiceResponse> {
    const input = snapshotInput(request);                  // INPUT FREEZE: before the first await
    const ref = typeof commandRef === 'string' ? commandRef : '';
    const p = principal(ctx);
    const req = (input.ok ? ownEntries(input.value) : null) ?? {};
    const rid = req['request_id'];
    if (typeof p === 'string') return deny('REGENERATE', rid, p, 'PRE_GATE');
    if (!input.ok) return deny('REGENERATE', rid, 'REQUEST_NOT_CLONEABLE', 'PRE_GATE', p.actor.actor_id);
    const po = poOf(req['purchase_order_id']);
    if (typeof rid !== 'string' || !ID_RE.test(rid) || po === null) return deny('REGENERATE', rid, 'REQUEST_SHAPE_INVALID', 'PRE_GATE', p.actor.actor_id);
    const acts: ReadonlyArray<ServiceAction> = ['PO_DOCUMENT_REGENERATE', 'PO_DOCUMENT_GENERATE'];
    const command = req['command'];
    const invalid = (): ServiceResponse | null => (command !== COMMAND || !ID_RE.test(ref)
      ? { state: 'NONE', reason: 'REGENERATE_REQUEST_INVALID', request_id: rid, render_called: false, writes: 0 } : null);
    const sg = await settleGate('REGENERATE', p.actor, acts, rid, await gateBind('REGENERATE', p.actor, acts, rid, po, invalid));
    if ('final' in sg) return sg.final;
    const g = sg.gate;
    if ('cause' in g) return deny('REGENERATE', rid, g.cause, 'GATE', p.actor.actor_id, 'PO_DOCUMENT_REGENERATE');
    if ('mismatch' in g) return idMismatch(rid);
    if ('answer' in g) return projected(g.answer);      // validation refusal: the gate rolled back, nothing persisted
    const call = track('REGENERATE', rid, g.granted, p, 'NOT_REACHED');
    call.gate_note = sg.note;
    call.before = await snap(rid, call);
    // the id is bound to THIS PO now (persisted): an existing record can only be this PO's
    let existing: JobRecord | null;
    try { existing = await S.registry.get(rid); } catch (e) {
      return unknownOutcome('REGENERATE', p.actor, acts, rid, g.granted, false, call, 'REGISTRY_UNREADABLE: ' + errCode(e));
    }
    if (existing) {
      const out = projected({ state: String(existing.state), reason: 'REGENERATE_REQUEST_ID_ALREADY_USED', request_id: rid, render_called: false, writes: 0, request_bound: true });
      await journal(call, 'DISCLOSED', out.reason, '');
      return out;
    }
    let reg: { ok: true; created: boolean } | { ok: false; reason: string };
    try { reg = await S.registerRegenerate(ref, rid, po, p.actor.actor_id); } catch (e) {
      call.regen = 'UNKNOWN';
      return unknownOutcome('REGENERATE', p.actor, acts, rid, g.granted, false, call, 'REGENERATE_COMMAND_WRITE_UNKNOWN: ' + errCode(e));
    }
    if (!reg.ok) {
      call.regen = 'REFUSED';
      // business writes 0, but the gate DID persist the binding: request_bound says so
      const out = projected({ state: 'NONE', reason: reg.reason, request_id: rid, render_called: false, writes: 0, request_bound: true });
      await journal(call, 'DISCLOSED', out.reason, '');
      return out;
    }
    call.regen = reg.created ? 'CREATED' : 'EXISTING_SAME';
    return machineStage(call, p.actor, acts, input.value, machineCtx(p, g.granted.scope), { regenerate_command_ref: ref });
  }

  /**
   * PUBLIC named manual resolution of a document HOLD / UNKNOWN (Owner 3A, OD-20261218-03). The recovery POLICY is decided
   * (query the original request_id, its receipt and artifact; a named, authorised person resolves it; never an automatic
   * regeneration under a new id), but no resolver ROLE is designated and identity / roles are not implemented: the entry
   * is DEFAULT-DENY. Asked of the policy like everything else (DENY -> uniform DENY); even an ALLOW executes nothing
   * (refusal HOLD_RESOLUTION_OWNER_PENDING). Never reaches the machine, never writes the job registry.
   * EVERY call, at every stage, appends one audit.audit_log row (PO_DOCUMENT_MANUAL_RESOLUTION_DEFAULT_DENY) before the
   * answer; a failed audit write never changes the answer (best effort, like the effect journal).
   */
  async function resolveHold(requestId: unknown, ctx: C, decision: unknown): Promise<ServiceResponse> {
    const requested = typeof decision === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(decision) ? decision : 'UNRECOGNISED';   // read once, at entry
    const note: { stage: AuthzStage; cause: string; actor: string | null } = { stage: 'PRE_GATE', cause: '', actor: null };
    const answer = await resolveHold0(requestId, ctx, note);
    if (S.manualResolution && typeof S.manualResolution.record === 'function') {
      try {
        await S.manualResolution.record({ request_id: typeof requestId === 'string' && ID_RE.test(requestId) ? requestId : null, actor_id: note.actor, stage: note.stage,
          cause: note.cause, decision_requested: requested, answered: answer['decision'] === 'DENY' ? 'DENY' : 'REFUSED_OWNER_PENDING' });
      } catch { /* the audit must not change the answer */ }
    }
    return answer;
  }
  async function resolveHold0(requestId: unknown, ctx: C, note: { stage: AuthzStage; cause: string; actor: string | null }): Promise<ServiceResponse> {
    const stop = (stage: AuthzStage, cause: string, actorId?: string): ServiceResponse => {
      note.stage = stage; note.cause = cause;
      return deny('HOLD_RESOLVE', requestId, cause, stage, actorId, actorId ? 'PO_DOCUMENT_HOLD_RESOLVE' : undefined);
    };
    const p = principal(ctx);
    if (typeof p === 'string') return stop('PRE_GATE', p);
    note.actor = p.actor.actor_id;
    if (typeof requestId !== 'string' || !ID_RE.test(requestId)) return stop('PRE_GATE', 'REQUEST_ID_INVALID', p.actor.actor_id);
    const acts: ReadonlyArray<ServiceAction> = ['PO_DOCUMENT_HOLD_RESOLVE'];
    const g = await gateLookup('HOLD_RESOLVE', p.actor, acts, requestId);
    if (!('granted' in g)) return stop('GATE', 'cause' in g ? g.cause : 'GATE_UNEXPECTED', p.actor.actor_id);
    let rec: JobRecord | null;
    try { rec = await S.registry.get(requestId); } catch { return stop('AFTER_GATE', 'REGISTRY_UNREADABLE', p.actor.actor_id); }
    if (!rec) return stop('AFTER_GATE', 'RECORD_NOT_FOUND', p.actor.actor_id);
    // the policy said ALLOW, but a NAMED resolver identity / role does not exist yet: nothing is executed (default deny)
    note.stage = 'AFTER_MACHINE'; note.cause = 'NAMED_RESOLVER_NOT_IMPLEMENTED_DEFAULT_DENY';
    // no job-registry write on this path (the lookup gate writes nothing, the machine is not called): writes:0 is true;
    // the audit row written by resolveHold() is not a registry write (contract V5)
    const out = await release('HOLD_RESOLVE', p.actor, acts, requestId, g.granted,
      { state: 'NONE', reason: MANUAL_RESOLUTION_REFUSAL_REASON, refused: true, request_id: requestId, render_called: false, writes: 0 }, true, null);
    if (out['decision'] === 'DENY') note.cause = 'AFTER_MACHINE_RECHECK_DENY';
    return out;
  }

  return Object.freeze({ run, query, regenerate, resolveHold, j6Mode });
}
