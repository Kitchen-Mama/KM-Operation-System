// SKU-DEV-MVP-READ-1 PROPOSAL (not applied; for Codex review) — target pin + post-bind ownership for the FULL API start
// (server/scripts/start.ts). Intended location if adopted: server/src/full-api-start.ts of a NEW candidate (never the sealed one).
// Self-contained on purpose (no imports), so the logic can be reviewed and tested where it stands.
//
// MVP-1 (post-bind cleanup, same class as AO1-01): the current start.ts binds, then does mkdirSync / writeFileSync(.run/server.pid) /
// logger.event / console.log / signal registration with no try. A throw there reaches main().catch(), which prints START_FAILED and
// sets exitCode = 1 while the listener stays open. runOwnedStart owns the listener from the bind until success is returned: a failure of
// the PID write, the started log or the announce closes exactly this run's listener once (bounded wait), removes only this run's own PID
// record and only when the close is confirmed, and returns exit 2 with the original stage code. Same states as runAuthOnlyStart.
// MVP-2 (target pin): loadConfig accepts ANY <ref>.supabase.co and ports 55910-55919 (default 55910). The MVP approval names one Dev
// project and one port, so fullApiTargetErrors refuses anything else BEFORE loadConfig / bundle / bind. No default, no other port.
export type ApiHandler = (req: Request, meta: { bodyBytesOnGet?: number }) => Promise<Response>;
export interface EventLogger { event(name: string, d: Readonly<Record<string, string | number | boolean>>): void }

export const FULL_API_FLAG = '--approved-dev-start';
export const FULL_API_PORT = 55910;
export const FULL_API_ORIGIN = 'http://127.0.0.1:55910';
export const FULL_API_SUPABASE_URL = 'https://reviewonlyprojectabc.supabase.co';
export const FULL_API_CLOSE_TIMEOUT_MS = 5000;
const REF_RE = /^[\x21-\x7e][\x20-\x7e]{0,127}$/;

/** Pure target checks (no fs, no bundle). Empty errors = the environment names exactly the approved Dev target. */
export function fullApiTargetErrors(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): { code: string; errors: string[] } {
  if (!argv.includes(FULL_API_FLAG)) return { code: 'FLAG_MISSING', errors: ['start needs ' + FULL_API_FLAG + ' (named Owner approval)'] };
  const ref = env['KM_DEV_START_APPROVAL_REF'];
  if (!ref || !REF_RE.test(ref)) return { code: 'APPROVAL_REF_MISSING', errors: ['KM_DEV_START_APPROVAL_REF is missing or not printable'] };
  const errors: string[] = [];
  if (env['SUPABASE_SERVICE_ROLE_KEY'] !== undefined || env['SERVICE_ROLE_KEY'] !== undefined) errors.push('SERVICE_ROLE_KEY_MUST_NOT_BE_SET');
  let u: URL | null = null;
  const url = env['KM_DEV_SUPABASE_URL'];
  if (url) { try { u = new URL(url); } catch { u = null; } }
  if (!u || u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.pathname !== '/' || u.search !== '' || u.hash !== '' || u.origin !== FULL_API_SUPABASE_URL) {
    errors.push('KM_DEV_SUPABASE_URL must be exactly ' + FULL_API_SUPABASE_URL);
  }
  if (env['KM_DEV_PORT'] !== String(FULL_API_PORT)) errors.push('KM_DEV_PORT must be exactly ' + FULL_API_PORT);
  if (env['KM_DEV_PORT_RANGE'] !== undefined && env['KM_DEV_PORT_RANGE'] !== FULL_API_PORT + '-' + FULL_API_PORT) errors.push('KM_DEV_PORT_RANGE must be unset or ' + FULL_API_PORT + '-' + FULL_API_PORT);
  if (env['KM_DEV_ALLOWED_ORIGINS'] !== FULL_API_ORIGIN) errors.push('KM_DEV_ALLOWED_ORIGINS must be exactly ' + FULL_API_ORIGIN);
  const pk = env['KM_DEV_SUPABASE_PUBLISHABLE_KEY'], ak = env['KM_DEV_SUPABASE_ANON_KEY'];
  if (pk !== undefined && ak !== undefined) errors.push('give only one of KM_DEV_SUPABASE_PUBLISHABLE_KEY / KM_DEV_SUPABASE_ANON_KEY');
  const key = pk ?? ak ?? '';
  if (!key) errors.push('KM_DEV_SUPABASE_PUBLISHABLE_KEY missing');
  else if (/^sb_secret_/.test(key) || /service_role/.test(key) || /[\s"'<>]/.test(key)) errors.push('not a publishable key');
  return { code: errors.length ? 'TARGET_REFUSED' : 'OK', errors };
}

export type Listener = { url: string; port: number; close: () => Promise<void> };
export type Binder = (handler: ApiHandler, port: number) => Promise<Listener>;
export type PidRecord = { pid: number; port: number };
export type RunResult = { exitCode: 0; url: string; close: () => Promise<void> }
  | { exitCode: 2; code: string; errors: string[]; release: 'NOT_BOUND' | 'RELEASED' | 'RELEASE_UNCONFIRMED'; pidRecord?: string };

/** Binds once with the injected binder and owns the listener until success is returned. Never throws after the bind; never retries,
 *  never tries another port, never signals a process. */
export async function runOwnedStart(i: { handler: ApiHandler; port: number; origin: string; logger: EventLogger; binder: Binder;
  pidWriter: (rec: PidRecord) => void; pid: number; pidRemover?: (rec: PidRecord) => boolean; announce?: (s: Listener) => void; closeTimeoutMs?: number }): Promise<RunResult> {
  const note = (name: string, d: Readonly<Record<string, string | number | boolean>>): void => { try { i.logger.event(name, d); } catch { /* outcome already decided */ } };
  let s: Listener;
  try { s = await i.binder(i.handler, i.port); }
  catch (e) {
    const code = e instanceof Error && /^[A-Z_]{3,40}$/.test(e.message) ? e.message : 'START_FAILED';
    note('refused', { code });
    return { exitCode: 2, code, errors: [code + ' on ' + i.origin + ': nothing was stopped, no other port tried'], release: 'NOT_BOUND' };
  }
  const rec: PidRecord = { pid: i.pid, port: s.port };
  let stage = 'PID_WRITE', pidWritten = false;
  try {
    i.pidWriter(rec); pidWritten = true;
    stage = 'STARTED_LOG'; i.logger.event('started', { url: s.url, port: s.port, mode: 'full-api' });
    stage = 'ANNOUNCE'; if (i.announce) i.announce(s);
    return { exitCode: 0, url: s.url, close: s.close };
  } catch {
    const code = stage + '_FAILED';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = await Promise.race([
      Promise.resolve().then(() => s.close()).then(() => 'RELEASED' as const, () => 'RELEASE_UNCONFIRMED' as const),
      new Promise<'RELEASE_UNCONFIRMED'>(res => { timer = setTimeout(() => res('RELEASE_UNCONFIRMED'), i.closeTimeoutMs ?? FULL_API_CLOSE_TIMEOUT_MS); }),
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
      errors: [code + ' after bind on ' + i.origin + ': ' + (release === 'RELEASED' ? 'this run\'s listener was closed' : 'release NOT confirmed - the port may still be held') + '; no retry, no other port'] };
  }
}
