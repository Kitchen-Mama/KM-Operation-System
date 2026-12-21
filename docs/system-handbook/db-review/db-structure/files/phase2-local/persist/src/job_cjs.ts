// CANDIDATE (offline, local only). Loads A's cjs job module (po_job_state_machine.cjs, read-only, not copied) and
// checks its shape at run time: the require() result is `unknown` (types/node-min.d.ts), never trusted by a cast alone.
import { createRequire } from 'node:module';
import type { RegistryAdapter, LeaseAdapter, ClockAdapter, RendererAdapter, SourceAdapter, Actor } from './contract.ts';

export interface CjsCtx { readonly worker_id: string; readonly actor_id?: string; readonly actor?: Actor | null | undefined; }
export interface CjsAdapters {
  readonly registry: RegistryAdapter; readonly lease: LeaseAdapter; readonly clock: ClockAdapter;
  readonly renderer: RendererAdapter; readonly source: SourceAdapter; readonly core: { readonly timeZone: string; readonly formatYmd?: unknown };
}
export interface CjsMachine {
  run(request: unknown, ctx: CjsCtx): Promise<unknown>;
  query(requestId: string, opt?: { probe?: boolean }): Promise<unknown>;
}
export interface CjsJobModule {
  readonly COMMAND: string;
  createJobMachine(adapters: CjsAdapters, config?: { lease_ttl_ms?: number }): CjsMachine;
}
export interface CjsPreviewModule { readonly intlFormatYmd: unknown; }

function fn(o: Record<string, unknown>, k: string): boolean { return typeof o[k] === 'function'; }

export function loadCjsJob(absPath: string): CjsJobModule {
  const m: unknown = createRequire(import.meta.url)(absPath);
  if (!m || typeof m !== 'object') throw new Error('CJS_JOB_MODULE_INVALID');
  const o = m as Record<string, unknown>;
  if (!fn(o, 'createJobMachine') || o['COMMAND'] !== 'PO_DOCUMENT_GENERATE_V1') throw new Error('CJS_JOB_MODULE_INVALID: shape');
  const create = o['createJobMachine'] as (a: unknown, c?: unknown) => unknown;
  return {
    COMMAND: 'PO_DOCUMENT_GENERATE_V1',
    createJobMachine(adapters, config) {
      const mm: unknown = create(adapters, config);
      if (!mm || typeof mm !== 'object' || !fn(mm as Record<string, unknown>, 'run') || !fn(mm as Record<string, unknown>, 'query')) throw new Error('CJS_JOB_MACHINE_INVALID');
      return mm as CjsMachine;
    }
  };
}
export function loadCjsPreview(absPath: string): CjsPreviewModule {
  const m: unknown = createRequire(import.meta.url)(absPath);
  if (!m || typeof m !== 'object' || typeof (m as Record<string, unknown>)['intlFormatYmd'] !== 'function') throw new Error('CJS_PREVIEW_MODULE_INVALID');
  return { intlFormatYmd: (m as Record<string, unknown>)['intlFormatYmd'] };
}
