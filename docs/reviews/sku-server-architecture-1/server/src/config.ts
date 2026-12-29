// Server configuration. Read ONCE at start from an explicit env object; nothing here has a default that pretends a
// cloud setting exists. The upstream URL is fixed at start and never taken from a request (no arbitrary upstream).
// The anon/publishable key is a PUBLIC value (it identifies the project); it is not an authorisation credential.
// A service-role key is never read: the variable name is refused if present, so it cannot leak into this process.

export interface ServerConfig {
  readonly supabaseUrl: string;          // https://<ref>.supabase.co (or an explicitly allow-listed Dev host)
  readonly anonKey: string;
  readonly host: '127.0.0.1';
  readonly portRange: readonly [number, number];
  readonly port: number;                 // CONNECT-1: the ONE port the same-origin Dev entry binds (default 55910; never 55920)
  readonly allowedOrigins: readonly string[];   // exact origins, e.g. http://127.0.0.1:55910
  readonly upstreamTimeoutMs: number;
  readonly sourcePageSize: number;       // rows per PostgREST page (keyset), 50-1000
  readonly sourceMaxRows: number;        // ceiling per table; above it the read FAILS (SOURCE_TOO_LARGE), never truncates
}

export type ConfigResult = { ok: true; config: ServerConfig } | { ok: false; errors: string[] };

const PORT_MIN = 55910, PORT_MAX = 55919;

export function loadConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult {
  const errors: string[] = [];
  if (env['SUPABASE_SERVICE_ROLE_KEY'] !== undefined || env['SERVICE_ROLE_KEY'] !== undefined) errors.push('SERVICE_ROLE_KEY_MUST_NOT_BE_SET');
  const url = env['KM_DEV_SUPABASE_URL'];
  let supabaseUrl = '';
  if (!url) errors.push('KM_DEV_SUPABASE_URL missing');
  else {
    let u: URL | null = null;
    try { u = new URL(url); } catch { errors.push('KM_DEV_SUPABASE_URL invalid'); }
    if (u) {
      if (u.protocol !== 'https:') errors.push('KM_DEV_SUPABASE_URL must be https');
      if (u.pathname !== '/' || u.search !== '' || u.hash !== '' || u.username !== '' || u.password !== '') errors.push('KM_DEV_SUPABASE_URL must be an origin only');
      if (!/^[a-z0-9]{8,40}\.supabase\.co$/.test(u.hostname)) errors.push('KM_DEV_SUPABASE_URL host must be <project-ref>.supabase.co');
      supabaseUrl = u.origin;
    }
  }
  // the PUBLIC project key: KM_DEV_SUPABASE_PUBLISHABLE_KEY (current name) or KM_DEV_SUPABASE_ANON_KEY (legacy name); not both
  if (env['KM_DEV_SUPABASE_PUBLISHABLE_KEY'] !== undefined && env['KM_DEV_SUPABASE_ANON_KEY'] !== undefined) errors.push('give only one of KM_DEV_SUPABASE_PUBLISHABLE_KEY / KM_DEV_SUPABASE_ANON_KEY');
  const anonKey = env['KM_DEV_SUPABASE_PUBLISHABLE_KEY'] ?? env['KM_DEV_SUPABASE_ANON_KEY'] ?? '';
  if (!anonKey) errors.push('KM_DEV_SUPABASE_PUBLISHABLE_KEY missing');
  else if (/^sb_secret_/.test(anonKey) || /service_role/.test(anonKey)) errors.push('a secret / service-role key is not a publishable key');
  const port = Number(env['KM_DEV_PORT'] ?? String(PORT_MIN));
  if (!(Number.isInteger(port) && port >= PORT_MIN && port <= PORT_MAX)) errors.push('KM_DEV_PORT must be an integer within 55910-55919 (55920 is not available)');
  const range = (env['KM_DEV_PORT_RANGE'] ?? `${PORT_MIN}-${PORT_MAX}`).split('-').map(Number);
  const lo = range[0] ?? NaN, hi = range[1] ?? NaN;
  if (!(Number.isInteger(lo) && Number.isInteger(hi) && lo >= PORT_MIN && hi <= PORT_MAX && lo <= hi)) errors.push('KM_DEV_PORT_RANGE must lie within 55910-55919');
  const origins = (env['KM_DEV_ALLOWED_ORIGINS'] ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (origins.length === 0) errors.push('KM_DEV_ALLOWED_ORIGINS missing (exact local origins)');
  for (const o of origins) {
    if (o === '*' || o.includes('*')) { errors.push('wildcard origin refused'); continue; }
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(o)) errors.push('origin not a local http origin: ' + o);
  }
  const timeout = Number(env['KM_DEV_UPSTREAM_TIMEOUT_MS'] ?? '5000');
  if (!(Number.isInteger(timeout) && timeout >= 500 && timeout <= 15000)) errors.push('KM_DEV_UPSTREAM_TIMEOUT_MS out of range');
  const pageSize = Number(env['KM_DEV_SOURCE_PAGE_SIZE'] ?? '500');
  if (!(Number.isInteger(pageSize) && pageSize >= 50 && pageSize <= 1000)) errors.push('KM_DEV_SOURCE_PAGE_SIZE out of range (50-1000)');
  const maxRows = Number(env['KM_DEV_SOURCE_MAX_ROWS'] ?? '20000');
  if (!(Number.isInteger(maxRows) && maxRows >= 1 && maxRows <= 100000)) errors.push('KM_DEV_SOURCE_MAX_ROWS out of range (1-100000)');
  if (errors.length) return { ok: false, errors };
  return { ok: true, config: Object.freeze({ supabaseUrl, anonKey, host: '127.0.0.1', portRange: [lo, hi] as const, port, allowedOrigins: Object.freeze(origins), upstreamTimeoutMs: timeout, sourcePageSize: pageSize, sourceMaxRows: maxRows }) };
}

/** CONNECT-1 same-origin rule: the page, the callback and /api share ONE origin, so the only allowed browser origin is
 *  exactly http://127.0.0.1:<port>. Anything else (another port, localhost, a list) is refused before binding. */
export function sameOriginErrors(c: ServerConfig): string[] {
  const want = 'http://127.0.0.1:' + c.port;
  return c.allowedOrigins.length === 1 && c.allowedOrigins[0] === want ? [] : ['KM_DEV_ALLOWED_ORIGINS must be exactly ' + want + ' for the same-origin Dev entry'];
}
/** The exact values the Owner enters (Google OAuth client, Supabase URL configuration) for a given port. Used when the
 *  default port is busy: the server does NOT move silently; it prints this list for an explicit re-configuration. */
export function providerSettingsFor(port: number, supabaseUrl: string | null): { googleJavascriptOrigin: string; supabaseSiteUrl: string; supabaseRedirectAllowlist: string; googleRedirectUri: string } {
  const origin = 'http://127.0.0.1:' + port;
  return { googleJavascriptOrigin: origin, supabaseSiteUrl: origin, supabaseRedirectAllowlist: origin + '/auth/callback',
    googleRedirectUri: supabaseUrl ? supabaseUrl + '/auth/v1/callback' : '(the Callback URL shown on the Dev Supabase Google provider page)' };
}
