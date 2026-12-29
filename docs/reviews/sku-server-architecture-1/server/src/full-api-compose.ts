// SKU-DEV-MVP-CANDIDATE-1 — the full API start sequence and composition, written so every step is testable offline with fakes.
// Importing this module reads nothing, binds nothing and calls nothing. scripts/start.ts is the only caller that passes real argv / env /
// fs / fetch / binder / PID writer; tests pass fakes and never import that script (it runs main() on import).
//
// Order (MVP-2 first): 1. fullApiTargetErrors (exact Dev project, exact 127.0.0.1:55910, flag + reference, publishable key only) —
// before the config, the SDK lock, the bundle or any bind; 2. loadConfig + sameOriginErrors; 3. SDK lock + static bundle;
// 4. composition (createFullApiApp); 5. runOwnedStart (MVP-1: bind once, own the listener, close it on any post-bind failure).
// MR1-01: the SKU source runs with maxAttempts = 1 (an existing option of createSupabaseSkuSource; the source module is unchanged).
// A revision change during one read therefore FAILS that request (503 DATA_UNAVAILABLE / SOURCE_CHANGING) instead of restarting
// the read. No other behaviour changes: same principal adapter, same routes, same projection, same ten-role read map, same static handler.
import { loadConfig, sameOriginErrors } from './config.ts';
import type { ServerConfig } from './config.ts';
import { createApp } from './app.ts';
import { createSupabasePrincipalAdapter } from './principal-supabase.ts';
import type { FetchLike } from './principal-supabase.ts';
import { createSupabaseSkuSource } from './sku-source-supabase.ts';
import type { GetLike } from './sku-source-supabase.ts';
import { SKU_GENERAL_READ_MAP } from './policy.ts';
import type { Logger } from './redact.ts';
import { createStaticHandler, createDevHandler } from './static.ts';
import { loadShellStaticBundle } from './static-shell.ts';   // C0-SKU-LIVE-SHELL-1-V2: "/" is the Live-style shell (static.ts unchanged)
import type { PackReader } from './static.ts';
import { FULL_API_ORIGIN, fullApiTargetErrors, runOwnedStart } from './full-api-start.ts';
import type { Binder, Listener, PidRecord, RunResult } from './full-api-start.ts';

/** MR1-01: one attempt per read. Raising it needs a revised operation card and a named Owner approval. */
export const MVP_SOURCE_MAX_ATTEMPTS = 1;

/** The API app exactly as the full API start composes it. */
export function createFullApiApp(d: { cfg: ServerConfig; principalFetch: FetchLike; sourceFetch: GetLike; logger: Logger }) {
  const c = d.cfg;
  return createApp({
    principals: createSupabasePrincipalAdapter({ supabaseUrl: c.supabaseUrl, anonKey: c.anonKey, timeoutMs: c.upstreamTimeoutMs, fetch: d.principalFetch }),
    skus: createSupabaseSkuSource({ supabaseUrl: c.supabaseUrl, anonKey: c.anonKey, timeoutMs: c.upstreamTimeoutMs, fetch: d.sourceFetch,
      pageSize: c.sourcePageSize, maxRows: c.sourceMaxRows, maxAttempts: MVP_SOURCE_MAX_ATTEMPTS }),
    capabilities: SKU_GENERAL_READ_MAP,              // Owner ten-role policy: read only in the first slice
    allowedOrigins: c.allowedOrigins,
    logger: d.logger,
  });
}

export type SdkState = 'SERVED' | 'ABSENT' | 'HASH_MISMATCH';
export interface FullApiStartDeps {
  argv: readonly string[]; env: Readonly<Record<string, string | undefined>>;
  reader: PackReader; readSdkLockSha: () => string | null; sha256: (b: Uint8Array) => string; logger: Logger;
  principalFetch: FetchLike; sourceFetch: GetLike;
  binder: Binder; pidWriter: (rec: PidRecord) => void; pidRemover?: (rec: PidRecord) => boolean; announce?: (s: Listener, sdk: SdkState) => void;
  pid: number; closeTimeoutMs?: number;
}

/** The whole start. A refusal before the bind never calls the binder, never writes a PID record and never reads the bundle. */
export async function runFullApiStart(d: FullApiStartDeps): Promise<RunResult> {
  const note = (name: string, x: Readonly<Record<string, string | number | boolean>>): void => { try { d.logger.event(name, x); } catch { /* outcome stays */ } };
  const refuse = (code: string, errors: string[]): RunResult => { note('refused', { code }); return { exitCode: 2, code, errors, release: 'NOT_BOUND' }; };
  const t = fullApiTargetErrors(d.argv, d.env);
  if (t.errors.length) return refuse(t.code, t.errors);
  const c = loadConfig(d.env);
  if (!c.ok) return refuse('CONFIG_INVALID', c.errors);
  const so = sameOriginErrors(c.config);
  if (so.length) return refuse('ORIGIN_REFUSED', so);
  const cfg = c.config;
  const bundle = loadShellStaticBundle(d.reader, d.readSdkLockSha(), d.sha256);
  const api = createFullApiApp({ cfg, principalFetch: d.principalFetch, sourceFetch: d.sourceFetch, logger: d.logger });
  const stat = createStaticHandler({ assets: bundle.assets, runtime: { origin: FULL_API_ORIGIN, supabaseUrl: cfg.supabaseUrl, publishableKey: cfg.anonKey }, logger: d.logger });
  const handler = createDevHandler({ api, static: stat });
  const announce = d.announce;
  return runOwnedStart({
    handler: (req, m) => handler(req, m), port: cfg.port, origin: FULL_API_ORIGIN, logger: d.logger, binder: d.binder, pidWriter: d.pidWriter, pid: d.pid,
    ...(d.pidRemover ? { pidRemover: d.pidRemover } : {}),
    ...(announce ? { announce: (s: Listener) => announce(s, bundle.sdk) } : {}),
    ...(d.closeTimeoutMs !== undefined ? { closeTimeoutMs: d.closeTimeoutMs } : {}),
  });
}
