// C0-SKU-LIVE-SHELL-1-V2 — the Live-style shell served at "/" by the same one-origin Dev handler (static.ts is UNCHANGED and
// still owns the CSP header, the dev-config script, the 404 / 405 rules and createStaticHandler / createDevHandler).
// What differs from static.ts's loadStaticBundle():
//   * "/" (and the callback, which is the same page) is the generated shell entry frontend/shell/live-shell.entry.html,
//     not the two-pages-at-once interactions-3 entry;
//   * the boot is frontend/shell/km-sku-shell.boot.js (the interactions-3 boot with two anchored replacements); the old boot
//     path /assets/js/sku-api-mode.boot.js is NOT served (one boot, one mounted module at a time);
//   * four shell files are added to the exact allowlist: km-sku-shell.js / .css, the pinned km-sticky-header.css and the two
//     pinned local logos (image/png). No directory, no path arithmetic, every body read once at start.
// The SDK rule is static.ts's: served only when present AND matching the SDK-1 lock; the SDK script tag is added only then.
// Importing this module reads nothing and opens nothing.
import { ALLOWLIST, IMAGE_ALLOWLIST, SDK_PATH, SDK_FILE, APP_PATH, CONFIG_PATH } from './static.ts';
import type { PackReader, StaticAsset } from './static.ts';

export const SHELL_ENTRY_FILE = 'frontend/shell/live-shell.entry.html';
export const SHELL_BOOT_PATH = '/assets/js/km-sku-shell.boot.js';
export const OLD_BOOT_PATH = '/assets/js/sku-api-mode.boot.js';

/** Exact served path -> pack-relative file: static.ts's ALLOWLIST minus the old boot, plus the shell files. */
export const SHELL_ALLOWLIST: ReadonlyArray<readonly [string, string]> = Object.freeze(
  ALLOWLIST.filter(([p]) => p !== OLD_BOOT_PATH).concat([
    ['/assets/css/km-sticky-header.css', 'frontend/shell/css/km-sticky-header.css'],   // pinned Local file, unchanged
    ['/assets/css/km-sku-shell.css', 'frontend/shell/km-sku-shell.css'],
    ['/assets/js/km-sku-shell.js', 'frontend/shell/km-sku-shell.js'],
    [SHELL_BOOT_PATH, 'frontend/shell/km-sku-shell.boot.js'],
  ]).map(x => Object.freeze([x[0], x[1]]) as readonly [string, string]));
/** The two pinned Local logos (header logo, favicon). Same-origin, img-src 'self'; the CSP is not widened. */
export const SHELL_IMAGE_ALLOWLIST: ReadonlyArray<readonly [string, string]> = Object.freeze(IMAGE_ALLOWLIST.concat([
  ['/assets/img/logo_1024_1024-removebg_2.png', 'frontend/shell/img/logo_1024_1024-removebg_2.png'],
  ['/assets/img/logo_500_500-removebg.png', 'frontend/shell/img/logo_500_500-removebg.png'],
]).map(x => Object.freeze([x[0], x[1]]) as readonly [string, string]));

/** Rewrites the shell entry's relative references to served paths and drops its meta CSP (the header replaces it).
 *  Every rewrite must hit exactly once and no relative reference may remain, else it throws (a drifted entry is refused). */
export function buildServedShellEntry(entryHtml: string, withSdk: boolean): string {
  let s = entryHtml.replace(/\r\n/g, '\n');
  const once = (a: string, b: string): void => { if (s.split(a).length !== 2) throw new Error('SHELL_ENTRY_ANCHOR ' + a); s = s.replace(a, () => b); };
  const meta = /\n\s*<meta http-equiv="Content-Security-Policy"[^>]*>/;
  if (!meta.test(s)) throw new Error('SHELL_ENTRY_ANCHOR csp-meta'); s = s.replace(meta, '');
  for (const c of ['base', 'components', 'layout', 'responsive-foundation', 'sku-details', 'sku-handbook']) once(`href="../baseline/css/${c}.css"`, `href="/assets/css/${c}.css"`);
  once('href="./css/km-sticky-header.css"', 'href="/assets/css/km-sticky-header.css"');
  once('href="../sku-api-mode.css"', 'href="/assets/css/sku-api-mode.css"');
  once('href="./km-sku-shell.css"', 'href="/assets/css/km-sku-shell.css"');
  once('href="./img/logo_500_500-removebg.png"', 'href="/assets/img/logo_500_500-removebg.png"');
  once('src="./img/logo_1024_1024-removebg_2.png"', 'src="/assets/img/logo_1024_1024-removebg_2.png"');
  once('src="../entry/dev-config.js"', `src="${CONFIG_PATH}"`);
  for (const j of ['km-sku-api-adapter', 'km-sku-session', 'sku-pages-controller', 'sku-api-mode', 'km-sku-units', 'km-sku-form', 'km-sku-csv', 'km-sku-workspace', 'km-sku-workspace-ui']) once(`src="../${j}.js"`, `src="/assets/js/${j}.js"`);
  once('src="../auth/supabase-auth-adapter.js"', 'src="/assets/js/auth/supabase-auth-adapter.js"');
  once('src="../auth/callback-url.js"', 'src="/assets/js/auth/callback-url.js"');
  once('src="./km-sku-shell.js"', 'src="/assets/js/km-sku-shell.js"');
  once('<script src="./km-sku-shell.boot.js"></script>', (withSdk ? `<script src="${SDK_PATH}"></script>\n  ` : '') + `<script src="${SHELL_BOOT_PATH}"></script>`);
  if (/(src|href)="\.{1,2}\//.test(s)) throw new Error('SHELL_ENTRY_RELATIVE_REF_LEFT');
  if (/(src|href)="(https?:)?\/\//i.test(s)) throw new Error('SHELL_ENTRY_EXTERNAL_REF');
  return s;
}

/** Same contract as static.ts's loadStaticBundle (read once at start; the result feeds static.ts's createStaticHandler). */
export function loadShellStaticBundle(reader: PackReader, sdkSha256: string | null, sha256: (b: Uint8Array) => string): { assets: Map<string, StaticAsset>; sdk: 'SERVED' | 'ABSENT' | 'HASH_MISMATCH' } {
  const assets = new Map<string, StaticAsset>();
  const type = (p: string): string => p.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
  for (const [served, rel] of SHELL_ALLOWLIST) assets.set(served, { type: type(served), body: reader.text(rel) });
  for (const [served, rel] of SHELL_IMAGE_ALLOWLIST) { const b = reader.bytes(rel); if (b) assets.set(served, { type: 'image/png', body: new Uint8Array(b) }); }   // missing = not served
  let sdk: 'SERVED' | 'ABSENT' | 'HASH_MISMATCH' = 'ABSENT';
  const b = reader.bytes(SDK_FILE);
  if (b) {
    if (sdkSha256 && sha256(b) === sdkSha256) { assets.set(SDK_PATH, { type: type(SDK_PATH), body: new TextDecoder().decode(b) }); sdk = 'SERVED'; } else sdk = 'HASH_MISMATCH';
  }
  assets.set(APP_PATH, { type: 'text/html; charset=utf-8', body: buildServedShellEntry(reader.text(SHELL_ENTRY_FILE), sdk === 'SERVED') });
  return { assets, sdk };
}
