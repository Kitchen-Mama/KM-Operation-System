// SKU-DEV-AUTH-ONLY-2 (C0-R1: post-bind failure closes the own listener, see runAuthOnlyStart) / SKU-DEV-AUTH-ONLY-1 — start PLAN for the Auth-only server, written so every refusal is testable offline with fakes.
// Importing this module reads nothing and opens nothing. scripts/start-auth-only.ts is the only caller that passes real
// argv / env / fs / binder / PID writer; tests pass fakes and never import that script.
//
// Order (SC1-01): every check below runs BEFORE the bundle is read, BEFORE anything binds and BEFORE a PID is written:
//   1. the explicit flag --approved-auth-only-start and a non-empty KM_DEV_START_APPROVAL_REF (printable, <= 128 chars)
//   2. no service-role variable in the environment
//   3. KM_DEV_SUPABASE_URL, normalized, is EXACTLY https://reviewonlyprojectabc.supabase.co (another well-formed project is refused)
//   4. KM_DEV_PORT is EXACTLY "55910" and KM_DEV_ALLOWED_ORIGINS is EXACTLY "http://127.0.0.1:55910" (both required; no default,
//      no list, no localhost, no other port)
//   5. a publishable key is present (one of the two names) and does not look like a secret / service-role key
// Then the bundle (lock + pinned SDK + exact assets + exact entry scripts) is loaded; any failure refuses.
// run(): a refused plan never calls the binder and never writes a PID. A binder failure (busy port or anything else) is
// reported once: no retry, no other port, no PID. After a successful bind, see runAuthOnlyStart (C0-R1).
import type { Logger } from './redact.ts';
import type { AuthOnlyAsset, PackReader } from './static-auth-only.ts';
import { AUTH_ONLY_ORIGIN, AUTH_ONLY_PORT, AUTH_ONLY_SUPABASE_URL, createAuthOnlyHandler, loadAuthOnlyBundle } from './static-auth-only.ts';

export const AUTH_ONLY_FLAG = '--approved-auth-only-start';
export type AuthOnlyHandler = (req: Request, meta: { bodyBytesOnGet?: number }) => Promise<Response>;
export type PlanResult = { ok: true; port: number; origin: string; approvalRef: string; handler: AuthOnlyHandler; assets: ReadonlyMap<string, AuthOnlyAsset> }
  | { ok: false; code: string; errors: string[] };

const REF_RE = /^[\x21-\x7e][\x20-\x7e]{0,127}$/;

/** Pure target checks (no bundle, no fs). Returns the list of refusals, empty when the environment names exactly the approved target. */
export function authOnlyTargetErrors(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): { code: string; errors: string[] } {
  const errors: string[] = [];
  if (!argv.includes(AUTH_ONLY_FLAG)) return { code: 'FLAG_MISSING', errors: ['start needs ' + AUTH_ONLY_FLAG + ' (Owner approval A6)'] };
  const ref = env['KM_DEV_START_APPROVAL_REF'];
  if (!ref || !REF_RE.test(ref)) return { code: 'APPROVAL_REF_MISSING', errors: ['KM_DEV_START_APPROVAL_REF (the Owner approval reference) is missing or not printable'] };
  if (env['SUPABASE_SERVICE_ROLE_KEY'] !== undefined || env['SERVICE_ROLE_KEY'] !== undefined) errors.push('SERVICE_ROLE_KEY_MUST_NOT_BE_SET');
  const url = env['KM_DEV_SUPABASE_URL'];
  let u: URL | null = null;
  if (url) { try { u = new URL(url); } catch { u = null; } }
  if (!u || u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.pathname !== '/' || u.search !== '' || u.hash !== '' || u.origin !== AUTH_ONLY_SUPABASE_URL) {
    errors.push('KM_DEV_SUPABASE_URL must be exactly ' + AUTH_ONLY_SUPABASE_URL);
  }
  if (env['KM_DEV_PORT'] !== String(AUTH_ONLY_PORT)) errors.push('KM_DEV_PORT must be exactly ' + AUTH_ONLY_PORT);
  if (env['KM_DEV_ALLOWED_ORIGINS'] !== AUTH_ONLY_ORIGIN) errors.push('KM_DEV_ALLOWED_ORIGINS must be exactly ' + AUTH_ONLY_ORIGIN);
  const pk = env['KM_DEV_SUPABASE_PUBLISHABLE_KEY'], ak = env['KM_DEV_SUPABASE_ANON_KEY'];
  if (pk !== undefined && ak !== undefined) errors.push('give only one of KM_DEV_SUPABASE_PUBLISHABLE_KEY / KM_DEV_SUPABASE_ANON_KEY');
  const key = pk ?? ak ?? '';
  if (!key) errors.push('KM_DEV_SUPABASE_PUBLISHABLE_KEY missing');
  else if (/^sb_secret_/.test(key) || /service_role/.test(key) || /[\s"'<>]/.test(key)) errors.push('not a publishable key');
  return { code: errors.length ? 'TARGET_REFUSED' : 'OK', errors };
}

/** Plan: target checks first, then the bundle. Nothing here binds, fetches or writes. */
export function planAuthOnlyStart(i: { argv: readonly string[]; env: Readonly<Record<string, string | undefined>>; reader: PackReader; sha256: (b: Uint8Array) => string; logger: Logger }): PlanResult {
  const t = authOnlyTargetErrors(i.argv, i.env);
  if (t.errors.length) return { ok: false, code: t.code, errors: t.errors };
  const b = loadAuthOnlyBundle(i.reader, i.sha256);
  if (!b.ok) return { ok: false, code: b.code, errors: ['bundle refused: ' + b.code] };
  const key = i.env['KM_DEV_SUPABASE_PUBLISHABLE_KEY'] ?? i.env['KM_DEV_SUPABASE_ANON_KEY'] ?? '';
  const h = createAuthOnlyHandler({ assets: b.assets, publishableKey: key, logger: i.logger });
  return { ok: true, port: AUTH_ONLY_PORT, origin: AUTH_ONLY_ORIGIN, approvalRef: i.env['KM_DEV_START_APPROVAL_REF'] ?? '', handler: (req: Request) => h(req), assets: b.assets };
}

export type Binder = (handler: AuthOnlyHandler, port: number) => Promise<{ url: string; port: number; close: () => Promise<void> }>;
export type PidRecord = { pid: number; port: number };
export type PidWriter = (rec: PidRecord) => void;
/** C0-R1: removes ONLY the PID record this run wrote (the caller compares the stored record with rec before removing anything).
 *  Returns true only if it removed this run's record; false = absent or another record (left untouched). */
export type PidRemover = (rec: PidRecord) => boolean;
/** C0-R1: everything a successful start still has to do after the record is written (console line, signal handlers). Runs while
 *  the listener is still owned by this function: if it throws, the listener is closed like any other post-bind failure. */
export type Announce = (s: { url: string; port: number; close: () => Promise<void> }) => void;
/** release: NOT_BOUND = nothing was bound; RELEASED = this run's listener closed (close() resolved); RELEASE_UNCONFIRMED = close()
 *  rejected or did not finish in time: the port may still be held and nothing claims it was freed.
 *  pidRecord: NOT_WRITTEN / REMOVED_OWN / NOT_OWN_LEFT (file absent or holds another record: untouched) / KEPT_RELEASE_UNCONFIRMED
 *  (kept so the normal stop procedure can still find the process) / REMOVE_FAILED / NO_REMOVER. */
export type RunResult = { exitCode: 0; url: string; close: () => Promise<void> }
  | { exitCode: 2; code: string; errors: string[]; release: 'NOT_BOUND' | 'RELEASED' | 'RELEASE_UNCONFIRMED'; pidRecord?: string };

export const AUTH_ONLY_CLOSE_TIMEOUT_MS = 5000;

/** Runs a plan with an injected binder and PID writer. Refused plan / binder failure -> exit 2, no PID, no retry, no other port.
 *  C0-R1 (AO1-01): once the binder succeeded, the listener is OWNED here until success is returned. A failure of the PID write, the
 *  started log or announce closes exactly that listener once (bounded wait), removes only this run's own PID record and only when the
 *  close is confirmed, and returns exit 2 with the ORIGINAL failure code. A logger that throws never replaces that outcome. No retry,
 *  no other port, no bind again, no process is signalled. This function does not throw after the bind. */
export async function runAuthOnlyStart(i: { argv: readonly string[]; env: Readonly<Record<string, string | undefined>>; reader: PackReader; sha256: (b: Uint8Array) => string;
  logger: Logger; binder: Binder; pidWriter: PidWriter; pid: number; pidRemover?: PidRemover; announce?: Announce; closeTimeoutMs?: number }): Promise<RunResult> {
  const note = (name: string, d: Readonly<Record<string, string | number | boolean>>): void => { try { i.logger.event(name, d); } catch { /* the outcome already decided stays */ } };
  const p = planAuthOnlyStart(i);
  if (!p.ok) { note('refused', { code: p.code }); return { exitCode: 2, code: p.code, errors: p.errors, release: 'NOT_BOUND' }; }
  let s: { url: string; port: number; close: () => Promise<void> };
  try { s = await i.binder(p.handler, p.port); }
  catch (e) {
    const code = e instanceof Error && /^[A-Z_]{3,40}$/.test(e.message) ? e.message : 'START_FAILED';
    note('refused', { code });
    return { exitCode: 2, code, errors: [code + ' on ' + p.origin + ': nothing was stopped, no other port tried'], release: 'NOT_BOUND' };
  }
  // ---- from here the listener belongs to this run
  const rec: PidRecord = { pid: i.pid, port: s.port };
  let stage = 'PID_WRITE', pidWritten = false;
  try {
    i.pidWriter(rec); pidWritten = true;
    stage = 'STARTED_LOG'; i.logger.event('started', { url: s.url, port: s.port, mode: 'auth-only' });
    stage = 'ANNOUNCE'; if (i.announce) i.announce({ url: s.url, port: s.port, close: s.close });
    return { exitCode: 0, url: s.url, close: s.close };
  } catch {
    const code = stage + '_FAILED';
    const ms = i.closeTimeoutMs ?? AUTH_ONLY_CLOSE_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = await Promise.race([
      Promise.resolve().then(() => s.close()).then(() => 'RELEASED' as const, () => 'RELEASE_UNCONFIRMED' as const),
      new Promise<'RELEASE_UNCONFIRMED'>(res => { timer = setTimeout(() => res('RELEASE_UNCONFIRMED'), ms); }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    let pidRecord = 'NOT_WRITTEN';
    if (pidWritten) {
      if (release !== 'RELEASED') pidRecord = 'KEPT_RELEASE_UNCONFIRMED';
      else if (!i.pidRemover) pidRecord = 'NO_REMOVER';
      else { try { pidRecord = i.pidRemover(rec) === true ? 'REMOVED_OWN' : 'NOT_OWN_LEFT'; } catch { pidRecord = 'REMOVE_FAILED'; } }
    }
    note('start_failed', { code, release, pidRecord });
    return { exitCode: 2, code, release, pidRecord,
      errors: [code + ' after bind on ' + p.origin + ': ' + (release === 'RELEASED' ? 'this run\'s listener was closed' : 'release NOT confirmed - the port may still be held') + '; no retry, no other port'] };
  }
}
