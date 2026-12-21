// CANDIDATE (offline, local only) - NOT the production server, NOT deployed, NOT a GS file.
// ADAPTER INTERFACES (stable surface for task E persistence). Documented in ROUND/D/INTERFACES.md.
// Types describe the contract; they are NOT validation and NOT authorization: every implementation must still validate
// its own inputs at runtime, and the job validates every adapter result it relies on.
//
// Interface version: ADAPTERS_V2 (2026-12-18 b, agent A): job shapes come from CODE/contract (PO_JOB_CONTRACT_V2);
// SourceAdapter.readSnapshot (optional) and RenderJob.source_version / render_input_format added. ADAPTERS_V1 was
// documented in the prior round's ROUND/D/INTERFACES.md (read-only now); CODE/contract/CONTRACT.md is current.
import type { FormatYmd, DateOnlyFn, ProcDateOnlyFn } from './dates.ts';
import type { Grid } from './util.ts';

export const ADAPTERS_VERSION = 'ADAPTERS_V2';

// ------------------------------------------------------------------ core (pure cores; date service boundary)
export type TodayAdapter = string | (() => string | undefined);
export interface CoreAdapters {
  /** IANA zone used for every date (required; never the process zone). */
  readonly timeZone: string;
  readonly formatYmd?: FormatYmd;
  readonly dateOnly?: DateOnlyFn;
  readonly procurementDateOnly?: ProcDateOnlyFn;
  /** replaces shipmentToday_() where the pin reads a clock; the issue path passes the order date instead. */
  readonly today?: TodayAdapter | undefined;
}
export interface ResolvedCore {
  readonly timeZone: string;
  dateOnly(v: unknown): string | null;
  procurementDateOnly(v: unknown): string;
  readonly today: TodayAdapter | undefined;
  readonly injected: 'dateOnly' | 'formatYmd';
}

/** Source tables as value grids (row 0 = header); null = sheet / table absent. */
export interface SourceTables {
  readonly purchase_orders?: Grid | null;
  readonly purchase_order_lines?: Grid | null;
  readonly warehouses?: Grid | null;
  readonly sku_details?: Grid | null;
  readonly document_templates?: Grid | null;
}

// ------------------------------------------------------------------ errors raised by adapters
/** An adapter failure. definite === true means "known to have had no effect"; anything else is an unknown outcome. */
export interface AdapterErrorShape { readonly code?: string; readonly definite?: boolean; readonly message?: string; }
export const REGISTRY_ERROR_CODES = Object.freeze(['REGISTRY_STALE_FENCE', 'REGISTRY_VERSION_CONFLICT', 'REGISTRY_WRITE_REJECTED', 'REGISTRY_ACK_LOST'] as const);

// ------------------------------------------------------------------ job adapters
export interface ClockAdapter { now(): number; }

export type LeaseResult =
  | { readonly ok: true; readonly token: number; readonly expires_at: number; readonly took_over: string | null }
  | { readonly ok: false; readonly holder?: string; readonly expires_at: number };
export interface LeaseAdapter {
  /** Atomic acquire; an expired lease may be taken over. token MUST be strictly increasing per key (fencing). */
  acquire(key: string, owner: string, ttlMs: number): Promise<LeaseResult>;
  /** Release only if token still holds the lease. */
  release(key: string, token: number): Promise<{ readonly released: boolean }>;
}

// Job shapes: re-exported from the AUTHORITATIVE contract (CODE/contract/contract.ts, PO_JOB_CONTRACT_V2). They are
// NOT redefined here, so a contract change breaks this typecheck and persist's.
import type { JobState, Artifact, JobAttempt, AttemptPhase, JobHistoryEntry, JobReceipt, JobRecord, PublicOutcome, SourceSnapshotKind, RenderInputFormat } from '../../contract/contract.ts';
export type { JobState, Artifact, JobAttempt, AttemptPhase, JobHistoryEntry, JobReceipt, JobRecord, PublicOutcome, SourceSnapshotKind, RenderInputFormat };
export { PO_JOB_CONTRACT_VERSION } from '../../contract/contract.ts';
export interface RegistryAdapter {
  get(requestId: string): Promise<JobRecord | null>;
  /**
   * Compare-and-set write. MUST refuse (definite error) when cond.fence < stored fence (REGISTRY_STALE_FENCE) and when
   * stored version !== cond.expect_version (REGISTRY_VERSION_CONFLICT). On success returns the stored record with
   * version = previous + 1. An error whose outcome is unknown must NOT set definite: true.
   * The returned record is an ACK: it must carry this write's last_write_id and state, otherwise the job treats the write
   * as REGISTRY_ACK_MISMATCH (unknown outcome) and re-reads before deciding (test/job.test.ts "registry ack").
   */
  put(requestId: string, record: JobRecord, cond: { readonly expect_version: number; readonly fence: number }): Promise<JobRecord>;
}

export interface RenderJob {
  readonly render_key: string; readonly purchase_order_id: string | number; readonly file_name: string;
  readonly template_file_id: string; readonly template_key: string; readonly template_version: number;
  readonly source_checksum: string; readonly render_digest: string; readonly model: unknown;
  /** V2: format of render_digest (the pinned one) and the source version it covers ('' = none) */
  readonly render_input_format: RenderInputFormat; readonly source_version: string;
}
export type LookupResult =
  | { readonly status: 'FOUND'; readonly artifact: Artifact }
  | { readonly status: 'NOT_FOUND' }
  | { readonly status: 'UNKNOWN'; readonly error?: string };
export interface RendererAdapter {
  /** Must be idempotent per render_key (a second call with the same key returns the same artifact, never a second one). */
  render(job: RenderJob): Promise<Artifact>;
  lookup(renderKey: string): Promise<LookupResult>;
}
/** V2: one consistent read of every source row for the PO (agent B), with its version. See CODE/contract/CONTRACT.md. */
export interface SourceSnapshot {
  readonly tables: SourceTables;
  readonly source_version: string;
  readonly snapshot_kind: SourceSnapshotKind;
}
export interface SourceAdapter {
  readTables(purchaseOrderId: string | number): Promise<SourceTables>;
  /** optional; when present the jobs use it INSTEAD of readTables and pin its source_version (CONTRACT.md "source") */
  readSnapshot?(purchaseOrderId: string | number): Promise<SourceSnapshot>;
}

// ------------------------------------------------------------------ actor + policy (SYNTHETIC in this round)
/** Who is acting. authenticated must come from a trusted identity adapter, never from the request body. */
export interface Actor { readonly actor_id: string; readonly authenticated: boolean; readonly synthetic: boolean; }
export type PolicyAction = 'PO_DOCUMENT_GENERATE' | 'PO_DOCUMENT_QUERY' | 'PO_DOCUMENT_REGENERATE';
export interface PolicyResource { readonly purchase_order_id: string | number; }
export type PolicyDecision =
  | { readonly effect: 'ALLOW'; readonly rule_id: string; readonly authority: 'SYNTHETIC_NOT_FORMAL_AUTHORIZATION' | 'FORMAL' }
  | { readonly effect: 'DENY'; readonly reason: string };
export interface PolicyAdapter { decide(actor: Actor | null | undefined, action: PolicyAction, resource: PolicyResource): PolicyDecision; }

export interface JobAdapters {
  readonly registry: RegistryAdapter;
  readonly lease: LeaseAdapter;
  readonly clock: ClockAdapter;
  readonly renderer: RendererAdapter;
  readonly source: SourceAdapter;
  readonly core: CoreAdapters;
  /** REQUIRED. Default deny: a job without a policy adapter cannot be created. */
  readonly policy: PolicyAdapter;
}
