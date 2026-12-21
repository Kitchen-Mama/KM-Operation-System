// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// *** LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE ***
// A renderer adapter (ADAPTERS_V1 RendererAdapter) that writes a JSON "document" into a local directory under the test
// root. It is NOT Google Drive, NOT a real PO document renderer, calls no Google API and gives NO Drive create-if-absent
// guarantee. It exists so the job can be driven end-to-end with real files and a real database.
//
// create-if-absent per render_key: the content is written to a unique temp file, then hard-linked to the final name
// (link() fails with EEXIST if the name exists - atomic on NTFS / POSIX), so a crash never leaves a partial final file
// and two concurrent renders of one key produce ONE file. lookup(render_key) = FOUND iff the final file exists. The DB
// index jobs.local_artifact (C 0008, INSERT ... ON CONFLICT DO NOTHING) is written after the file (best effort) and again
// by the DONE transaction; the FILE is the authority for lookup.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync, linkSync, unlinkSync, readFileSync, readdirSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { lit } from './pg_session.ts';
import type { SessionProvider } from './pg_session.ts';
import { PersistError } from './contract.ts';
import type { RendererAdapter, RenderJob, LookupResult, Artifact } from './contract.ts';
import { stable } from './pg_store.ts';

export const LOCAL_ADAPTER_LABEL = 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE';

export interface RenderFault {
  readonly op: 'render' | 'lookup';
  /** render: 'reject' definite, nothing created | 'unknown' nothing created, unknown error | 'lost' created, then unknown
   *  error | 'hook' await hook() BEFORE creating | 'hook_after_create' create, then await hook() before returning.
   *  lookup: 'unknown' -> {status:'UNKNOWN'} | 'throw' */
  readonly mode: 'reject' | 'unknown' | 'lost' | 'hook' | 'hook_after_create' | 'throw';
  times: number;
  readonly hook?: (job: RenderJob) => Promise<void>;
}

function sha(s: string | Uint8Array): string { return createHash('sha256').update(s).digest('hex'); }
let tmpSeq = 0;

export interface LocalRenderer extends RendererAdapter {
  readonly root: string;
  readonly calls: { render: number; lookup: number };
  /** files this process created (a file created by another process is counted by listArtifacts) */
  created: number;
  readonly faults: RenderFault[];
  inject(f: Omit<RenderFault, 'times'> & { times?: number }): void;
}

export function fileFor(root: string, renderKey: string): { name: string; path: string } {
  const name = 'doc-' + sha(renderKey).slice(0, 32) + '.json';
  return { name, path: join(root, name) };
}
export function listArtifacts(root: string): string[] {
  return existsSync(root) ? readdirSync(root).filter((f) => /^doc-[0-9a-f]{32}\.json$/.test(f)).sort() : [];
}

export function createLocalRenderer(root: string, provider: SessionProvider | null): LocalRenderer {
  if (!isAbsolute(root)) throw new Error('LOCAL_ARTIFACT_ROOT_NOT_ABSOLUTE');
  mkdirSync(root, { recursive: true });
  const faults: RenderFault[] = [];
  const take = (op: RenderFault['op']): RenderFault | null => { for (const f of faults) if (f.op === op && f.times > 0) { f.times--; return f; } return null; };

  function readArtifact(path: string, name: string, renderKey: string): Artifact {
    const bytes = readFileSync(path, 'utf8');
    const doc: unknown = JSON.parse(bytes);
    if (!doc || typeof doc !== 'object') throw new PersistError('LOCAL_ARTIFACT_CORRUPT', false, name);
    const d = doc as Record<string, unknown>;
    if (d['label'] !== LOCAL_ADAPTER_LABEL || d['render_key'] !== renderKey) throw new PersistError('LOCAL_ARTIFACT_CORRUPT', false, name);
    return {
      document_id: 'SYN-LOCALDOC-' + sha(renderKey).slice(0, 16), render_key: renderKey, file_name: String(d['file_name'] ?? ''),
      template_file_id: String(d['template_file_id'] ?? ''), source_checksum: String(d['source_checksum'] ?? ''), render_digest: String(d['render_digest'] ?? ''),
      adapter: LOCAL_ADAPTER_LABEL, relative_path: name, bytes_sha256: sha(bytes)
    };
  }
  async function index(a: Artifact): Promise<void> {
    if (!provider) return;
    try {
      const s = await provider.get();
      await s.rows('INSERT INTO jobs.local_artifact (render_key, artifact_id, adapter, relative_path, bytes_sha256) VALUES (' +
        [lit(a.render_key), lit(a.document_id), lit(LOCAL_ADAPTER_LABEL), lit(String(a['relative_path'])), lit(String(a['bytes_sha256']))].join(', ') +
        ') ON CONFLICT (render_key) DO NOTHING RETURNING render_key');
    } catch { /* best effort: the DONE transaction writes the index row again; the file is the authority */ }
  }

  const api: LocalRenderer = {
    root, faults, calls: { render: 0, lookup: 0 }, created: 0,
    inject(f) { faults.push({ ...f, times: f.times ?? 1 }); },
    async render(job: RenderJob): Promise<Artifact> {
      api.calls.render++;
      if (typeof job.render_key !== 'string' || !/^POJOB1:/.test(job.render_key)) throw new PersistError('LOCAL_RENDER_KEY_INVALID', true);
      const f = take('render');
      if (f && f.mode === 'reject') throw new PersistError('RENDER_REJECTED', true, 'injected, nothing created');
      if (f && f.mode === 'unknown') throw new PersistError('RENDER_TIMEOUT', false, 'injected, nothing created');
      if (f && f.mode === 'hook' && f.hook) await f.hook(job);
      const { name, path } = fileFor(root, job.render_key);
      if (!existsSync(path)) {
        const body = stable({
          label: LOCAL_ADAPTER_LABEL, not_drive: true, synthetic_only: true, render_key: job.render_key, purchase_order_id: job.purchase_order_id,
          file_name: job.file_name, template_file_id: job.template_file_id, template_key: job.template_key, template_version: job.template_version,
          source_checksum: job.source_checksum, render_digest: job.render_digest, model: job.model
        }) + '\n';
        const tmp = join(root, '.tmp-' + process.pid + '-' + (++tmpSeq) + '-' + Date.now() + '.part');
        writeFileSync(tmp, body, { flag: 'wx' });
        try { linkSync(tmp, path); api.created++; }
        catch (e) { if (!(e && typeof e === 'object' && (e as { code?: string }).code === 'EEXIST')) { unlinkSync(tmp); throw e; } }
        unlinkSync(tmp);
      }
      const a = readArtifact(path, name, job.render_key);
      await index(a);
      if (f && f.mode === 'hook_after_create' && f.hook) await f.hook(job);
      if (f && f.mode === 'lost') throw new PersistError('RENDER_RESPONSE_LOST', false, 'injected, artifact created');
      return a;
    },
    async lookup(renderKey: string): Promise<LookupResult> {
      api.calls.lookup++;
      const f = take('lookup');
      if (f && f.mode === 'unknown') return { status: 'UNKNOWN', error: 'INJECTED' };
      if (f && f.mode === 'throw') throw new PersistError('RENDER_LOOKUP_UNAVAILABLE', false, 'injected');
      const { name, path } = fileFor(root, renderKey);
      if (!existsSync(path)) return { status: 'NOT_FOUND' };
      try { return { status: 'FOUND', artifact: readArtifact(path, name, renderKey) }; } catch { return { status: 'UNKNOWN', error: 'LOCAL_ARTIFACT_UNREADABLE' }; }
    }
  };
  return api;
}
