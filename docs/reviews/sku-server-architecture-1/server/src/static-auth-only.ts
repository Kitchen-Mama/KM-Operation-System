// SKU-DEV-AUTH-ONLY-1 — the Auth-only first-sign-in entry: ONE loopback origin that serves a sign-in-only page and NOTHING
// that reads data. NOT started in this pack (A6 / A6-NET not approved). Importing this module reads nothing and opens nothing.
//
// Structural isolation (SC1-03): this server has NO API app, NO principal adapter, NO SKU source, NO upstream fetch and proxies
// nothing. Every /api and /api/* path answers 404 AUTH_ONLY_NO_API for every method; any other path not in the exact map below
// answers 404 STATIC_NOT_FOUND (so /apix, /api.js, /entry/x are refused too). The CSP header is a SUPPLEMENT (a browser-side
// limit to the Supabase Auth path prefix); it is not what keeps data out — the missing routes and the missing data client are.
//
//   GET|HEAD /                     -> the Auth-only page (frontend/entry/auth-only.entry.html, byte for byte)
//   GET|HEAD /auth/callback        -> the SAME page (the boot cleans the URL before the SDK exchanges the code)
//   GET|HEAD /entry/dev-config.js  -> public runtime values only (origin, paths, the ONE Dev project URL, publishable key)
//   GET|HEAD the six exact assets  -> session / auth adapter / callback / boot / css, and the vendored SDK UMD
//
// Target (SC1-01): the Dev project, origin and callback are FIXED constants, not configuration. The start plan
// (auth-only-start.ts) refuses any other value before this module is used.
import type { Logger } from './redact.ts';
import { devConfigScript } from './static.ts';

export const AUTH_ONLY_SUPABASE_URL = 'https://reviewonlyprojectabc.supabase.co';
export const AUTH_ONLY_PORT = 55910;
export const AUTH_ONLY_ORIGIN = 'http://127.0.0.1:55910';
export const AUTH_ONLY_APP_PATH = '/', AUTH_ONLY_CALLBACK_PATH = '/auth/callback', AUTH_ONLY_CONFIG_PATH = '/entry/dev-config.js';
/** sha256 of frontend/vendor/supabase-js-2.121.0.umd.js recorded by SDK-1 (SDK-LOCK.json). Both the lock AND this pin must match. */
export const AUTH_ONLY_SDK_SHA256 = '4ec3b7e87b1e41c3b11e62ff3a5a066bb8f35cc18a9f06ea97e03ed58952b782';
export const AUTH_ONLY_SDK_VERSION = '2.121.0';
export const AUTH_ONLY_SDK_PATH = '/assets/vendor/supabase-js.umd.js', AUTH_ONLY_SDK_FILE = 'frontend/vendor/supabase-js-2.121.0.umd.js';
export const AUTH_ONLY_LOCK_FILE = 'frontend/vendor/SDK-LOCK.json';
export const AUTH_ONLY_ENTRY_FILE = 'frontend/entry/auth-only.entry.html';

/** Exact served path -> pack-relative file. No data script (km-sku-api-adapter / sku-pages-controller / sku-api-mode) is here. */
export const AUTH_ONLY_ASSETS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['/assets/css/base.css', 'frontend/baseline/css/base.css'],
  ['/assets/css/sku-api-mode.css', 'frontend/sku-api-mode.css'],
  ['/assets/js/km-sku-session.js', 'frontend/km-sku-session.js'],
  ['/assets/js/auth/supabase-auth-adapter.js', 'frontend/auth/supabase-auth-adapter.js'],
  ['/assets/js/auth/callback-url.js', 'frontend/auth/callback-url.js'],
  ['/assets/js/auth-only.boot.js', 'frontend/entry/auth-only.boot.js'],
].map(x => Object.freeze(x) as readonly [string, string]));

/** The exact <script src> order the entry page must have (checked at load; a different / extra script refuses the bundle). */
export const AUTH_ONLY_SCRIPT_ORDER: readonly string[] = Object.freeze([AUTH_ONLY_CONFIG_PATH, AUTH_ONLY_SDK_PATH, '/assets/js/km-sku-session.js',
  '/assets/js/auth/supabase-auth-adapter.js', '/assets/js/auth/callback-url.js', '/assets/js/auth-only.boot.js']);
export const AUTH_ONLY_STYLE_ORDER: readonly string[] = Object.freeze(['/assets/css/base.css', '/assets/css/sku-api-mode.css']);

export interface AuthOnlyAsset { readonly type: string; readonly body: string }
export interface PackReader { text(rel: string): string | null; bytes(rel: string): Uint8Array | null }
export type AuthOnlyBundle = { ok: true; assets: ReadonlyMap<string, AuthOnlyAsset>; sdkSha256: string }
  | { ok: false; code: 'SDK_LOCK_MISSING' | 'SDK_LOCK_INVALID' | 'SDK_LOCK_NOT_PINNED' | 'SDK_ABSENT' | 'SDK_HASH_MISMATCH' | 'ASSET_MISSING' | 'ENTRY_MISSING' | 'ENTRY_SCRIPTS_UNEXPECTED' | 'ENTRY_STYLES_UNEXPECTED' | 'ENTRY_INLINE_SCRIPT' };

const HEX64 = /^[0-9a-f]{64}$/;
const srcList = (html: string, re: RegExp): string[] => { const out: string[] = []; let m: RegExpExecArray | null; while ((m = re.exec(html)) !== null) out.push(m[1] ?? ''); return out; };
const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Reads the lock, the SDK and the six assets ONCE. Fail closed: a missing / malformed / unpinned lock, a missing SDK, an SDK whose
 *  bytes do not hash to BOTH the lock and the pin, a missing asset, or an entry page whose scripts / styles differ -> no bundle. */
export function loadAuthOnlyBundle(reader: PackReader, sha256: (b: Uint8Array) => string): AuthOnlyBundle {
  const lockText = reader.text(AUTH_ONLY_LOCK_FILE);
  if (lockText === null) return { ok: false, code: 'SDK_LOCK_MISSING' };
  let lock: unknown;
  try { lock = JSON.parse(lockText); } catch { return { ok: false, code: 'SDK_LOCK_INVALID' }; }
  const l = lock as Record<string, unknown> | null;
  if (!l || typeof l !== 'object' || Array.isArray(l) || typeof l['sha256'] !== 'string' || !HEX64.test(l['sha256']) || l['version'] !== AUTH_ONLY_SDK_VERSION
    || l['name'] !== '@supabase/supabase-js') return { ok: false, code: 'SDK_LOCK_INVALID' };
  if (l['sha256'] !== AUTH_ONLY_SDK_SHA256) return { ok: false, code: 'SDK_LOCK_NOT_PINNED' };
  const sdk = reader.bytes(AUTH_ONLY_SDK_FILE);
  if (sdk === null) return { ok: false, code: 'SDK_ABSENT' };
  if (sha256(sdk) !== AUTH_ONLY_SDK_SHA256) return { ok: false, code: 'SDK_HASH_MISMATCH' };
  const assets = new Map<string, AuthOnlyAsset>();
  const type = (p: string): string => p.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
  for (const [served, rel] of AUTH_ONLY_ASSETS) {
    const body = reader.text(rel);
    if (body === null) return { ok: false, code: 'ASSET_MISSING' };
    assets.set(served, { type: type(served), body });
  }
  assets.set(AUTH_ONLY_SDK_PATH, { type: type(AUTH_ONLY_SDK_PATH), body: new TextDecoder().decode(sdk) });
  const entry = reader.text(AUTH_ONLY_ENTRY_FILE);
  if (entry === null) return { ok: false, code: 'ENTRY_MISSING' };
  if (/<script(?![^>]*\ssrc=)[^>]*>/i.test(entry)) return { ok: false, code: 'ENTRY_INLINE_SCRIPT' };
  if (!sameList(srcList(entry, /<script[^>]*\ssrc="([^"]*)"/gi), AUTH_ONLY_SCRIPT_ORDER)) return { ok: false, code: 'ENTRY_SCRIPTS_UNEXPECTED' };
  if (!sameList(srcList(entry, /<link[^>]*\shref="([^"]*)"/gi), AUTH_ONLY_STYLE_ORDER)) return { ok: false, code: 'ENTRY_STYLES_UNEXPECTED' };
  assets.set(AUTH_ONLY_APP_PATH, { type: 'text/html; charset=utf-8', body: entry });
  return { ok: true, assets, sdkSha256: AUTH_ONLY_SDK_SHA256 };
}

/** The browser may connect ONLY under the Dev project's /auth/v1/ prefix (CSP path matching); no 'self', no /rest/v1, no other host.
 *  Top-level navigation to the authorize URL is not a connect-src request (stated limit, not a method allow-list). */
export function authOnlyCsp(): string {
  return `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${AUTH_ONLY_SUPABASE_URL}/auth/v1/; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
}

export const AUTH_ONLY_NO_API_BODY = '{"ok":false,"code":"AUTH_ONLY_NO_API"}';
export const isApiPath = (p: string): boolean => p === '/api' || p.startsWith('/api/');

/** The whole HTTP surface of the Auth-only server. Pure: (Request) -> Response; no fetch, no fs, no socket. */
export function createAuthOnlyHandler(d: { assets: ReadonlyMap<string, AuthOnlyAsset>; publishableKey: string; logger: Logger }) {
  const csp = authOnlyCsp();
  const cfgJs = devConfigScript({ origin: AUTH_ONLY_ORIGIN, supabaseUrl: AUTH_ONLY_SUPABASE_URL, publishableKey: d.publishableKey });
  const base: Record<string, string> = { 'Content-Security-Policy': csp, 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store', 'Cross-Origin-Opener-Policy': 'same-origin' };
  function out(method: string, path: string, status: number, code: string, type: string, body: string, extra: Record<string, string> = {}): Response {
    d.logger.access({ requestId: 'auth-only', method, route: 'AUTH_ONLY ' + (status === 200 ? path : code), status, code, ms: 0 });   // path only, never the query
    return new Response(method === 'HEAD' ? null : body, { status, headers: { ...base, 'Content-Type': type, ...extra } });
  }
  return (req: Request): Promise<Response> => {
    const u = new URL(req.url); const path = u.pathname;
    if (isApiPath(path)) return Promise.resolve(out(req.method, path, 404, 'AUTH_ONLY_NO_API', 'application/json', AUTH_ONLY_NO_API_BODY));
    if (req.method !== 'GET' && req.method !== 'HEAD') return Promise.resolve(out(req.method, path, 405, 'METHOD_NOT_ALLOWED', 'application/json', '{"ok":false,"code":"METHOD_NOT_ALLOWED"}', { Allow: 'GET, HEAD' }));
    if (path === AUTH_ONLY_CONFIG_PATH) return Promise.resolve(out(req.method, path, 200, 'OK', 'text/javascript; charset=utf-8', cfgJs));
    const a = d.assets.get(path === AUTH_ONLY_CALLBACK_PATH ? AUTH_ONLY_APP_PATH : path);
    if (!a) return Promise.resolve(out(req.method, path, 404, 'STATIC_NOT_FOUND', 'application/json', '{"ok":false,"code":"STATIC_NOT_FOUND"}'));
    return Promise.resolve(out(req.method, path, 200, 'OK', a.type, a.body));
  };
}
