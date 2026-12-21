// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// Interface file of the persistence adapters. The job-facing shapes are NOT redefined here: they come from the
// AUTHORITATIVE contract CODE/contract/contract.ts (PO_JOB_CONTRACT_V2, agent A 2026-12-18 b) - directly for the job /
// attempt / receipt / outcome shapes, and through ts/src/adapters.ts (ADAPTERS_V2) for the adapter interfaces, which
// re-exports the same contract types. A contract change therefore breaks this folder's typecheck too. The same adapter
// objects are handed to A's cjs `run()` (po_job_state_machine.cjs) and to D's `ts/src/job.ts` createJobMachine.
export {
  PO_JOB_CONTRACT_VERSION, ATTEMPT_OPEN, ATTEMPT_PHASES, CLOSED_ATTEMPT_OUTCOMES, JOB_STATES, TERMINAL_STATES, RENDER_INPUT_FORMAT_V1,
  RENDER_INPUT_FORMAT_V2, RENDER_INPUT_FORMATS, RENDER_KEY_RE, DIGEST_RE, SOURCE_VERSION_RE, PUBLIC_OUTCOMES, REUSE_REASON,
  isOpenAttempt, isAttemptPhase, pinnedRenderInputFormat, publicOutcomeOf, withPublicOutcome, parseRenderKey, J6_MODES,
  J6_FORMAL_MODE, J6_COMPAT_MODES, J6_COMPAT_AUTHORITY, J6_POLICY_REF, resolveJ6Mode, recoveryClassOf, outcomeKnowledgeOf, RECOVERY_CLASSES
} from '../../contract/contract.ts';
export type { AttemptPhase, PublicOutcome, RenderInputFormat, J6Mode, PoJobContractVersion, RecoveryClass, OutcomeKnowledge } from '../../contract/contract.ts';
import type {
  JobRecord, JobAttempt, JobHistoryEntry, JobReceipt, JobState, RegistryAdapter, LeaseAdapter, LeaseResult,
  RendererAdapter, RenderJob, LookupResult, Artifact, SourceAdapter, SourceTables, ClockAdapter, AdapterErrorShape,
  PolicyAdapter, PolicyDecision, Actor, SourceSnapshot
} from '../../ts/src/adapters.ts';

export type {
  JobRecord, JobAttempt, JobHistoryEntry, JobReceipt, JobState, RegistryAdapter, LeaseAdapter, LeaseResult,
  RendererAdapter, RenderJob, LookupResult, Artifact, SourceAdapter, SourceTables, ClockAdapter, AdapterErrorShape,
  PolicyAdapter, PolicyDecision, Actor, SourceSnapshot
};

/** PERSIST_PG_V2: contract V2 columns (persist 0010): attempt phase, contract_version, template pins, V2 digest format */
export const PERSIST_VERSION = 'PERSIST_PG_V2';
export const ADAPTERS_TARGET = 'ADAPTERS_V2';

/** Adapter error: definite === true only when the write is KNOWN to have had no effect (rolled back / never sent). */
export class PersistError extends Error implements AdapterErrorShape {
  readonly code: string;
  readonly definite: boolean;
  readonly detail: Readonly<Record<string, unknown>>;
  constructor(code: string, definite: boolean, message?: string, detail?: Record<string, unknown>) {
    super(code + (message ? ': ' + message : ''));
    this.code = code;
    this.definite = definite;
    this.detail = Object.freeze({ ...(detail ?? {}) });
  }
}

// J6 policy: REUSE_EXISTING is the decided policy (Owner 2A, OD-20261218-02, doc 22 D-U15 #du-15) and the formal
// default; REFUSE_DUPLICATE is a compatibility / negative-test mode only (contract.ts resolveJ6Mode, re-exported above).

export interface J6Conflict {
  readonly request_id: string;
  readonly purchase_order_id: string;
  readonly content_digest_sha256: string;
  readonly owner_request_id: string;
  readonly owner_generation_no: number;
  /** true: the refused write was an explicit REGENERATE whose previous generation is not settled (3A: no regeneration
   *  while the prior outcome is unknown / open). Such a conflict is never settled as a reuse. */
  readonly regenerate?: boolean;
}

/** Fault points of the registry write transaction (test-only injection, see pg_store.ts). */
export type PutFaultPoint = 'after_outbox_before_core' | 'before_commit' | 'after_commit';
export interface PutFault {
  readonly point: PutFaultPoint;
  /** which writes this applies to */
  readonly match: (requestId: string, record: JobRecord) => boolean;
  /** remaining uses */
  times: number;
  /** 'throw' = raise inside the transaction (rolls back); 'ack_lost' = after commit, throw an unknown-outcome error;
   *  'kill_session' = after commit is visible, kill the psql process before its answer is read; 'sql' = run statement */
  readonly mode: 'throw' | 'ack_lost' | 'kill_session' | 'sql';
  readonly sql?: string;
}
