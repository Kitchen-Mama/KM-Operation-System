// C0-SKU-INTERACTIONS-1 — in-memory repository for OFFLINE tests: one object that is both the read source (SkuSource,
// GENERAL projection exactly like sku-source-memory.ts) and the WriteStore (sku-writer.ts). It is NOT a database: it
// models the contract the SQL draft (db/proposals/0201_sku_writer.PROPOSAL.sql) must keep —
//   * a transaction works on deep copies; a refusal or a thrown error discards them (all-or-nothing);
//   * a commit bumps the ONE source revision once (the read side's consistency token);
//   * (actor, Idempotency-Key) -> fingerprint + committed answer; same key + same request replays, different request refused;
//   * refusals are not recorded (nothing was written, the caller may correct and retry with the same key).
// Failure injection for the client outcome model: failBeforeCommit (nothing written, error), loseResponseAfterCommit
// (written, but the caller never receives the answer -> the client must treat it as OUTCOME_UNKNOWN and re-read).
import type { Row, SharedSnapshot, ListingSnapshot } from './integrity.ts';
import type { SkuSource, SourceFail, SourceRevision } from './sku-source.ts';
import { selectList } from './contract/projection.ts';
import type { TableName } from './contract/register.generated.ts';
import type { MRow, StoreOutcome, TxDone, TxRefusal, TxView, WriteStore } from './sku-writer.ts';

export interface MemoryStoreOptions {
  skus: MRow[]; series: MRow[]; features: MRow[];
  revision?: string;
  clock?: () => string;          // commit timestamps; default: a strictly increasing synthetic ISO clock
}
export interface MemoryStore extends SkuSource, WriteStore {
  /** test hooks */
  inject: { failBeforeCommit: number; loseResponseAfterCommit: number; down: boolean; revoked: boolean };
  raw(): { skus: MRow[]; series: MRow[]; features: MRow[] };   // deep copy of every column (incl. price) for assertions
  revision(): string;
  commits(): number;
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const project = (t: TableName, rows: readonly MRow[]): Row[] => {
  const cols = selectList(t);
  return rows.map(r => { const o: Record<string, unknown> = {}; for (const c of cols) if (c in r) o[c] = r[c]; return Object.freeze(o); });
};
export class ResponseLost extends Error { constructor() { super('RESPONSE_LOST_AFTER_COMMIT'); } }

export function createMemoryStore(o: MemoryStoreOptions): MemoryStore {
  let data = { skus: clone(o.skus), series: clone(o.series), features: clone(o.features) };
  let rev = BigInt(o.revision ?? '1');
  let tick = Date.UTC(2026, 11, 26, 1, 0, 0);
  const clock = o.clock ?? (() => { tick += 1000; return new Date(tick).toISOString(); });
  let seq = 0, commits = 0;
  const idem = new Map<string, { fp: string; result: unknown; revision: string }>();
  const inject = { failBeforeCommit: 0, loseResponseAfterCommit: 0, down: false, revoked: false };
  const fail = (): SourceFail | null => inject.down ? { ok: false, kind: 'UNAVAILABLE', reason: 'NETWORK' } : inject.revoked ? { ok: false, kind: 'ACCESS_REVOKED' } : null;

  return {
    inject,
    raw: () => clone(data),
    revision: () => rev.toString(),
    commits: () => commits,
    async loadShared(): Promise<{ ok: true; snapshot: SharedSnapshot; revision: SourceRevision } | SourceFail> {
      const f = fail(); if (f) return f;
      return { ok: true, revision: rev.toString(), snapshot: { sku_details: project('sku_details', data.skus), product_series: project('product_series', data.series), product_features: project('product_features', data.features) } };
    },
    async loadListings(): Promise<{ ok: true; snapshot: ListingSnapshot } | SourceFail> { return { ok: false, kind: 'SLICE_DISABLED' }; },
    async transact<T>(actorId: string, key: string, fp: string, fn: (tx: TxView) => TxRefusal | TxDone<T>): Promise<StoreOutcome<T>> {
      if (inject.down) return { kind: 'UNAVAILABLE', reason: 'NETWORK' };
      const k = actorId + '\u0000' + key;
      const prior = idem.get(k);
      if (prior) return prior.fp === fp ? { kind: 'COMMITTED', result: clone(prior.result) as T, revision: prior.revision, replayed: true } : { kind: 'KEY_REUSED' };
      if (inject.failBeforeCommit > 0) { inject.failBeforeCommit--; return { kind: 'UNAVAILABLE', reason: 'NOT_COMMITTED' }; }
      const work = clone(data);
      const stamp = clock();
      const tx: TxView = { skus: work.skus, series: work.series, features: work.features, now: () => stamp, newId: kind => kind + '-' + String(++seq).padStart(4, '0') };
      const r = fn(tx);                        // a throw propagates: nothing was committed
      if ('refuse' in r) return { kind: 'REFUSED', ...r.refuse };
      data = work; rev += 1n; commits++;
      idem.set(k, { fp, result: clone(r.done), revision: rev.toString() });
      if (inject.loseResponseAfterCommit > 0) { inject.loseResponseAfterCommit--; throw new ResponseLost(); }
      return { kind: 'COMMITTED', result: r.done, revision: rev.toString(), replayed: false };
    },
  };
}
