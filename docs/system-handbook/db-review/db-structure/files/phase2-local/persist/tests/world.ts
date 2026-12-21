// Test wiring: one "worker" = its own psql session(s) + PG store + local renderer + DB source + A's cjs job machine +
// the J6 service. Two workers = two independent DB sessions (two psql processes, two server backends).
import { SessionProvider, PgSession } from '../src/pg_session.ts';
import { createPgJobStore } from '../src/pg_store.ts';
import type { PgJobStore } from '../src/pg_store.ts';
import { createLocalRenderer } from '../src/local_artifact.ts';
import type { LocalRenderer } from '../src/local_artifact.ts';
import { createDbSource } from '../src/db_source.ts';
import type { DbSource } from '../src/db_source.ts';
import { loadCjsJob, loadCjsPreview } from '../src/job_cjs.ts';
import type { CjsMachine, CjsCtx } from '../src/job_cjs.ts';
import { createPersistentJobService } from '../src/service.ts';
import type { J6Mode, PolicyAdapter } from '../src/contract.ts';
import { createSyntheticIdentity, createSyntheticPolicy } from '../../ts/src/policy.ts';

// P2-INTEGRATION-04 (agent D): the service is DEFAULT DENY and takes its actor only from a trusted identity adapter.
// SYNTHETIC_NOT_FORMAL_AUTHORIZATION: workers act as SYN-ACTOR-1 (generate + query, un-scoped synthetic grant);
// SYN-CRED-ACTOR-REGEN authenticates SYN-ACTOR-REGEN for S08's explicit regenerate (opt.policy decides for it).
export const TEST_IDENTITY = createSyntheticIdentity([{ credential: 'SYN-CRED-ACTOR-1', actor_id: 'SYN-ACTOR-1' }, { credential: 'SYN-CRED-ACTOR-REGEN', actor_id: 'SYN-ACTOR-REGEN' }]);
export type WorkerCtx = CjsCtx & { readonly credential: string };
const TEST_POLICY = createSyntheticPolicy([{ rule_id: 'SYN-RULE-W-GEN', actor_id: 'SYN-ACTOR-1', action: 'PO_DOCUMENT_GENERATE' }, { rule_id: 'SYN-RULE-W-QRY', actor_id: 'SYN-ACTOR-1', action: 'PO_DOCUMENT_QUERY' }]);
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// ---- migration plan (A, P2-INTEGRATION-01 step 1) -------------------------------------------------------------------
// Order: C's frozen db/migrations 0001..0008, then EVERY persist/migrations/NNNN_<name>.up.sql in numeric order
// (0009 E, 0010 A, 0011 B, 0012 C, ...). Down = the exact reverse. Each directory is read single-level only.
// Every up file must have its .down.sql twin and ids must be unique, otherwise the plan is refused (no silent skip).
export interface MigrationStep { id: string; up: string; down: string; }
const MIG_RE = /^(\d{4})_[a-z0-9_]+\.up\.sql$/;
function listDir(dir: string, accept: (n: number) => boolean): MigrationStep[] {
  const names = readdirSync(dir);
  const out: MigrationStep[] = [];
  for (const f of names) {
    const m = MIG_RE.exec(f);
    if (!m || m[1] === undefined) continue;
    if (!accept(Number(m[1]))) continue;
    const down = f.replace(/\.up\.sql$/, '.down.sql');
    if (!names.includes(down)) throw new Error('MIGRATION_PLAN_REFUSED missing down file for ' + f);
    out.push({ id: f.replace(/\.up\.sql$/, ''), up: join(dir, f), down: join(dir, down) });
  }
  return out;
}
/** localDir = phase2-local. Returns { up: ordered steps, down: reverse order }. */
export function migrationPlan(localDir: string): { up: MigrationStep[]; down: MigrationStep[] } {
  const c = listDir(join(localDir, 'db', 'migrations'), (n) => n >= 1 && n <= 8);
  const p = listDir(join(localDir, 'persist', 'migrations'), (n) => n >= 9);
  const up = [...c, ...p].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const nums = up.map((s) => s.id.slice(0, 4));
  for (let i = 1; i < nums.length; i++) if (nums[i] === nums[i - 1]) throw new Error('MIGRATION_PLAN_REFUSED duplicate number ' + String(nums[i]));
  if (c.length !== 8) throw new Error('MIGRATION_PLAN_REFUSED expected C 0001..0008, found ' + c.length);
  return { up, down: up.slice().reverse() };
}

export interface WorldEnv {
  psql: string; url: string; artifactRoot: string; jobModulePath: string; previewModulePath: string; log: (s: string) => void;
}
export interface Worker {
  name: string; provider: SessionProvider; store: PgJobStore; renderer: LocalRenderer; source: DbSource; machine: CjsMachine;
  svc: ReturnType<typeof createPersistentJobService<WorkerCtx>>; ctx: WorkerCtx; close(): Promise<void>;
}

/** j6Mode is REQUIRED (COMMON-RULES rule 9: REUSE_EXISTING / REFUSE_DUPLICATE are candidates, neither is a default). */
export function makeWorker(env: WorldEnv, name: string, artifactDir: string, opt: { ttl?: number; j6Mode: J6Mode; policy?: PolicyAdapter; negativeControlNoClaim?: boolean }): Worker {
  const provider = new SessionProvider({ psql: env.psql, url: env.url, label: name, log: env.log });
  const store = createPgJobStore({ provider, log: env.log, openObserver: () => PgSession.open({ psql: env.psql, url: env.url, label: name + '-observer' }), testOnlyDisableContentClaim: opt.negativeControlNoClaim === true });
  const renderer = createLocalRenderer(artifactDir, provider);
  // B R1 (P2-INTEGRATION-02): the formal DB source reads every render table from the DB; masters are seeded by
  // scenarios.ts via source_fixtures.ts::seedSourceMastersSql() (static grids are refused: DB_SOURCE_STATIC_GRIDS_REMOVED).
  const source = createDbSource({ provider });
  const J = loadCjsJob(env.jobModulePath);
  const P = loadCjsPreview(env.previewModulePath);
  const machine = J.createJobMachine({ registry: store.registry, lease: store.lease, clock: store.clock, renderer, source, core: { timeZone: 'Asia/Taipei', formatYmd: P.intlFormatYmd } }, { lease_ttl_ms: opt.ttl ?? 60000 });
  const svc = createPersistentJobService<WorkerCtx>({ machine, store, j6Mode: opt.j6Mode, policy: opt.policy ?? TEST_POLICY, identity: TEST_IDENTITY, leaseTtlMs: opt.ttl ?? 60000 });
  return { name, provider, store, renderer, source, machine, svc, ctx: { worker_id: name, actor_id: 'SYN-ACTOR-1', credential: 'SYN-CRED-ACTOR-1' }, close: () => provider.close() };
}
