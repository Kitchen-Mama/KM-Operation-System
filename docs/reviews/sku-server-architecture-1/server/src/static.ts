// SKU-DEV-CONNECT-1 — same-origin Dev entry: ONE loopback origin serves the isolated entry page, a fixed static allowlist,
// the generated /entry/dev-config.js and (through app.ts) /api. Nothing else of the pack or the repo is reachable.
//
//   GET /                      -> the served entry page (generated from frontend/entry/sku-api-mode.entry.html)
//   GET /auth/callback         -> the SAME page; the boot sees the callback path, cleans the URL, the SDK exchanges the code.
//                                 It is a page, never an API endpoint; /api/* is never a callback.
//   GET /entry/dev-config.js   -> built from the runtime config: apiBaseUrl = this origin, paths, PUBLIC Supabase URL + key.
//   GET /assets/...            -> exact keys of the allowlist map only (no directory listing, no path arithmetic, no fs access
//                                 per request: every body is read once at start by loadStaticBundle()).
//   anything else              -> 404 STATIC_NOT_FOUND; methods other than GET/HEAD -> 405.
// Security headers on every static answer: CSP (connect-src 'self' + the ONE Dev Supabase origin; no wildcard), no-referrer
// (the callback URL carries ?code= — it must not leak in a Referer), nosniff, frame-ancestors 'none', no-store.
// The access log gets the PATH only, never the query string (the callback's code is never logged).
// Importing this module reads nothing and opens nothing.
import type { Logger } from './redact.ts';

export interface StaticAsset { readonly type: string; readonly body: string | Uint8Array<ArrayBuffer> }   // C0: Uint8Array = the synthetic image only
export interface StaticRuntime {
  readonly origin: string;                       // http://127.0.0.1:<port> (the bound port)
  readonly supabaseUrl: string | null;           // https://<ref>.supabase.co — PUBLIC; null = sign-in unavailable
  readonly publishableKey: string | null;        // PUBLIC project key; never a service-role key
}
export const APP_PATH = '/', CALLBACK_PATH = '/auth/callback', CONFIG_PATH = '/entry/dev-config.js';

/** Exact served path -> pack-relative file. Fixed list; adding a file is a code change and a test change. */
export const ALLOWLIST: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['/assets/css/base.css', 'frontend/baseline/css/base.css'],
  ['/assets/css/components.css', 'frontend/baseline/css/components.css'],
  ['/assets/css/layout.css', 'frontend/baseline/css/layout.css'],
  ['/assets/css/responsive-foundation.css', 'frontend/baseline/css/responsive-foundation.css'],
  ['/assets/css/sku-details.css', 'frontend/baseline/css/sku-details.css'],
  ['/assets/css/sku-handbook.css', 'frontend/baseline/css/sku-handbook.css'],
  ['/assets/css/sku-api-mode.css', 'frontend/sku-api-mode.css'],
  ['/assets/js/km-sku-api-adapter.js', 'frontend/km-sku-api-adapter.js'],
  ['/assets/js/km-sku-session.js', 'frontend/km-sku-session.js'],
  ['/assets/js/sku-pages-controller.js', 'frontend/sku-pages-controller.js'],
  ['/assets/js/sku-api-mode.js', 'frontend/sku-api-mode.js'],
  ['/assets/js/auth/supabase-auth-adapter.js', 'frontend/auth/supabase-auth-adapter.js'],
  ['/assets/js/auth/callback-url.js', 'frontend/auth/callback-url.js'],
  ['/assets/js/km-sku-units.js', 'frontend/km-sku-units.js'],                 // C0-SKU-INTERACTIONS-1
  ['/assets/js/km-sku-form.js', 'frontend/km-sku-form.js'],
  ['/assets/js/km-sku-csv.js', 'frontend/km-sku-csv.js'],                     // C0-SKU-INTERACTIONS-R1 EX05/EX06
  ['/assets/js/km-sku-workspace.js', 'frontend/km-sku-workspace.js'],
  ['/assets/js/km-sku-workspace-ui.js', 'frontend/km-sku-workspace-ui.js'],
  ['/assets/js/sku-api-mode.boot.js', 'frontend/entry/sku-api-mode.boot.js'],
].map(x => Object.freeze(x) as readonly [string, string]));
/** C0 DA10: same-origin image references resolve only to these exact synthetic files (img-src 'self'; the CSP is NOT widened).
 *  A reference outside this list is still saved as a reference, but nothing is served for it (404) and the page says so. */
export const IMAGE_ALLOWLIST: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['/assets/sku-images/syn-sample.png', 'frontend/sku-images/syn-sample.png'],
].map(x => Object.freeze(x) as readonly [string, string]));
/** The approved SDK bundle (SDK-1). Served ONLY if the file exists AND its sha256 matches the lock recorded at install time. */
export const SDK_PATH = '/assets/vendor/supabase-js.umd.js', SDK_FILE = 'frontend/vendor/supabase-js-2.121.0.umd.js';

/** Rewrites the offline entry's relative references to the served paths, drops its meta CSP (the header replaces it) and
 *  adds the SDK script only when the SDK is present. Every rewrite must hit exactly once, else it throws (no silent drift). */
export function buildServedEntry(entryHtml: string, withSdk: boolean): string {
  let s = entryHtml.replace(/\r\n/g, '\n');
  const once = (a: string, b: string): void => { if (s.split(a).length !== 2) throw new Error('ENTRY_ANCHOR ' + a); s = s.replace(a, b); };
  const meta = /\n\s*<meta http-equiv="Content-Security-Policy"[^>]*>/;
  if (!meta.test(s)) throw new Error('ENTRY_ANCHOR csp-meta'); s = s.replace(meta, '');
  for (const c of ['base', 'components', 'layout', 'responsive-foundation', 'sku-details', 'sku-handbook']) once(`href="../baseline/css/${c}.css"`, `href="/assets/css/${c}.css"`);
  once('href="../sku-api-mode.css"', 'href="/assets/css/sku-api-mode.css"');
  once('src="./dev-config.js"', `src="${CONFIG_PATH}"`);
  for (const j of ['km-sku-api-adapter', 'km-sku-session', 'sku-pages-controller', 'sku-api-mode', 'km-sku-units', 'km-sku-form', 'km-sku-csv', 'km-sku-workspace', 'km-sku-workspace-ui']) once(`src="../${j}.js"`, `src="/assets/js/${j}.js"`);
  once('src="../auth/supabase-auth-adapter.js"', 'src="/assets/js/auth/supabase-auth-adapter.js"');
  once('src="../auth/callback-url.js"', 'src="/assets/js/auth/callback-url.js"');
  once('<script src="./sku-api-mode.boot.js"></script>', (withSdk ? `<script src="${SDK_PATH}"></script>\n  ` : '') + '<script src="/assets/js/sku-api-mode.boot.js"></script>');
  if (/(src|href)="\.{1,2}\//.test(s)) throw new Error('ENTRY_RELATIVE_REF_LEFT');
  return s;
}

/** The only place the PUBLIC Supabase URL / publishable key reach the browser. JSON-encoded, frozen. */
export function devConfigScript(rt: StaticRuntime): string {
  const cfg = { apiBaseUrl: rt.origin, appPath: APP_PATH, callbackPath: CALLBACK_PATH, redirectTo: rt.origin + CALLBACK_PATH,
    supabase: rt.supabaseUrl && rt.publishableKey ? { url: rt.supabaseUrl, publishableKey: rt.publishableKey } : null };
  return '/* served by the Dev server from its runtime config; public values only: origin, paths, project URL, publishable key. */\n' +
    'window.KM_SKU_DEV_CONFIG = Object.freeze(' + JSON.stringify(cfg).replace(/</g, '\\u003c') + ');\n';
}

export function contentSecurityPolicy(rt: StaticRuntime): string {
  const connect = ["'self'"].concat(rt.supabaseUrl ? [rt.supabaseUrl] : []).join(' ');
  return `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${connect}; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
}

/** pack-relative reads, done ONCE at start (scripts/start.ts passes a node:fs reader; tests pass an in-memory one) */
export interface PackReader { text(rel: string): string; bytes(rel: string): Uint8Array | null }
/** Reads the allowlisted files ONCE (start time). sdkSha256: the integrity recorded by SDK-1; a mismatch = SDK not served. */
export function loadStaticBundle(reader: PackReader, sdkSha256: string | null, sha256: (b: Uint8Array) => string): { assets: Map<string, StaticAsset>; sdk: 'SERVED' | 'ABSENT' | 'HASH_MISMATCH' } {
  const assets = new Map<string, StaticAsset>();
  const type = (p: string): string => p.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
  for (const [served, rel] of ALLOWLIST) assets.set(served, { type: type(served), body: reader.text(rel) });
  for (const [served, rel] of IMAGE_ALLOWLIST) { const b = reader.bytes(rel); if (b) assets.set(served, { type: 'image/png', body: new Uint8Array(b) }); }   // missing = not served
  let sdk: 'SERVED' | 'ABSENT' | 'HASH_MISMATCH' = 'ABSENT';
  const b = reader.bytes(SDK_FILE);
  if (b) {
    if (sdkSha256 && sha256(b) === sdkSha256) { assets.set(SDK_PATH, { type: type(SDK_PATH), body: new TextDecoder().decode(b) }); sdk = 'SERVED'; } else sdk = 'HASH_MISMATCH';
  }
  const entry = buildServedEntry(reader.text('frontend/entry/sku-api-mode.entry.html'), sdk === 'SERVED');
  assets.set(APP_PATH, { type: 'text/html; charset=utf-8', body: entry });
  return { assets, sdk };
}

export function createStaticHandler(d: { assets: ReadonlyMap<string, StaticAsset>; runtime: StaticRuntime; logger: Logger }) {
  const csp = contentSecurityPolicy(d.runtime), cfgJs = devConfigScript(d.runtime);
  const base: Record<string, string> = { 'Content-Security-Policy': csp, 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store', 'Cross-Origin-Opener-Policy': 'same-origin' };
  function out(method: string, path: string, status: number, code: string, type: string, body: string | Uint8Array<ArrayBuffer>): Response {
    d.logger.access({ requestId: 'static', method, route: 'STATIC ' + (status === 200 ? path : code), status, code, ms: 0 });
    return new Response(method === 'HEAD' ? null : body, { status, headers: { ...base, 'Content-Type': type } });
  }
  return {
    handle(req: Request): Response {
      const u = new URL(req.url); const path = u.pathname;       // the query is never looked at or logged
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const r = out(req.method, path, 405, 'METHOD_NOT_ALLOWED', 'application/json', '{"ok":false,"code":"METHOD_NOT_ALLOWED"}'); r.headers.set('Allow', 'GET, HEAD'); return r;
      }
      if (path === CONFIG_PATH) return out(req.method, path, 200, 'OK', 'text/javascript; charset=utf-8', cfgJs);
      const key = path === CALLBACK_PATH ? APP_PATH : path;      // the callback is the entry page itself
      const a = d.assets.get(key);
      if (!a) return out(req.method, path, 404, 'STATIC_NOT_FOUND', 'application/json', '{"ok":false,"code":"STATIC_NOT_FOUND"}');
      return out(req.method, path, 200, 'OK', a.type, a.body);
    },
  };
}

/** One origin: /api/* to the API app, everything else to the static handler. /api is never served as a page or callback. */
export function createDevHandler(d: { api: { handle(req: Request, meta?: { bodyBytesOnGet?: number }): Promise<Response> }; static: { handle(req: Request): Response } }) {
  return (req: Request, meta: { bodyBytesOnGet?: number } = {}): Promise<Response> => {
    const p = new URL(req.url).pathname;
    return p === '/api' || p.startsWith('/api/') ? d.api.handle(req, meta) : Promise.resolve(d.static.handle(req));
  };
}
