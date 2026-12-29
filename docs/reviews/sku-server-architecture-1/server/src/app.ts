// HTTP application: (Request) -> Response. No socket here (server.ts binds it); tests call handle() directly.
//
// AUTH-DEV-SOURCE-2 slice = SKU Details + SKU Handbook (product_features) READ ONLY.
// Transport (unchanged from SOURCE-1):
//   * protected routes take the token ONLY from `Authorization: Bearer <token>`; a token in the URL is refused (400)
//     before anything else; a GET with a body is refused. GS keeps its own POST envelope field km_access_token for the
//     SAME DB semantics (km_my_access) — not handled here.
//   * CORS: exact allow-listed local origins only; never '*'. Tokens / Authorization / bodies are never logged or echoed.
// Routes:
//   GET  /api/me                                         identity echo (known roles only; unknown role strings counted)
//   POST /api/redeem                                     the ONLY write: self-service first activation
//   GET  /api/sites                                      the caller's granted site ids (from the principal; no data read)
//   GET  /api/sku-details?q&category&lifecycle&inventory_condition&sort&limit&cursor
//   GET  /api/sku-details/:sku_id
//   GET  /api/sku-filter-options                         CONNECT-2: lifecycle / category choices for the list filters, from the
//                                                        same shared index + revision as the list (read only, same gate)
//   GET  /api/sku-details/:sku_id/product-feature?language=     Handbook for one SKU (its series_id), exact language
//   GET  /api/product-features?series_id&language               exact series_id + language, no fallback
//   GET  /api/product-features/languages?series_id              languages present for a series (no content)
// Every data answer carries `source_revision`: the one revision all rows behind it were read at (PACK-1, ADS2-I01). A
// client combining two answers (SKU detail + its Handbook) compares them and re-reads on a mismatch.
// NOT registered (server-fixed, no query / header / env switch): marketplace_skus listing routes (Regional slice),
// any writer (SKU add / edit, import, price, inventory, shipment, snapshot refresh), any admin HTTP entry.
import type { PrincipalAdapter, Principal, ResolveResult } from './principal.ts';
import type { SkuSource, SourceFail } from './sku-source.ts';
import type { CapabilityMap, Gate } from './policy.ts';
import { isKmRole, requireActive, requireCapability } from './policy.ts';
import type { Logger } from './redact.ts';
import { buildShared } from './integrity.ts';
import type { SharedIndexes } from './integrity.ts';
import { featureFor, featureLanguages, listSkus, skuDetail, skuFeature, skuFilterOptions } from './sku-read-model.ts';
import type { SkuQuery } from './sku-read-model.ts';
import { canonicalLanguage } from './language.ts';
// C0-SKU-INTERACTIONS-1: writer routes exist ONLY when deps.writes is supplied (the offline in-memory composition).
import type { WriteStore, StoreOutcome, WriteKind } from './sku-writer.ts';
import { bodyGate, createSkuTx, fingerprint, patchSkuTx, putFeatureTx, renameSeriesTx, seriesRenamePreview } from './sku-writer.ts';
import { capabilitiesOf } from './policy.ts';
import type { Capability } from './policy.ts';
import { isGroup } from './sku-read-model.ts';
import type { LifecycleGroup } from './lifecycle.ts';

export interface AppDeps {
  readonly principals: PrincipalAdapter;
  readonly skus: SkuSource;
  readonly capabilities: CapabilityMap;
  readonly allowedOrigins: readonly string[];
  readonly logger: Logger;
  readonly requestId?: () => string;
  readonly now?: () => number;
  /** C0: the in-memory WriteStore. Absent (the real start) -> no writer route is registered: POST / PATCH / PUT answer 405 / 404. */
  readonly writes?: WriteStore;
}
export interface RequestMeta { readonly bodyBytesOnGet?: number }

type Json = Record<string, unknown>;
interface Ctx { token: string; principal: Principal; params: string[]; query: Map<string, string>; body: unknown; idem: string }
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';
interface RouteDef {
  name: string;
  method: Method;
  write?: boolean;
  re: RegExp;
  allowed: readonly string[];
  required: readonly string[];
  run: (c: Ctx) => Promise<[number, string, Json]>;
}

export const TOKEN_QUERY_KEYS: readonly string[] = ['access_token', 'refresh_token', 'token', 'km_access_token', 'apikey', 'authorization', 'jwt', 'id_token'];
export const IDENTITY_PARAMS: readonly string[] = ['actor', 'actor_id', 'user', 'user_id', 'role', 'roles', 'grant', 'grants', 'company', 'company_id',
  'company_legal_entity_id', 'scope', 'site_scope', 'site_ids', 'status'];
const TOKEN_RE = /^[A-Za-z0-9._~+/-]+=*$/;
const TEXT_PARAM_MAX = 64;
const CTRL = /[\u0000-\u001f\u007f]/;
export const WRITE_BODY_MAX = 32 * 1024;
export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;
const LIST_PARAM_MAX = 2048;
/** C0 multi-select list param: a JSON array of strings (each <= 64 chars, no control chars, <= 50 items). null element = "no value". */
export function multiParam(v: string | undefined, allowNull: boolean): (string | null)[] | null | false {
  if (v === undefined) return null;
  if (v.length > LIST_PARAM_MAX) return false;
  let a: unknown; try { a = JSON.parse(v); } catch { return false; }
  if (!Array.isArray(a) || a.length > 50) return false;
  for (const x of a) if (!(x === null && allowNull) && (typeof x !== 'string' || x.trim() === '' || x.length > TEXT_PARAM_MAX || CTRL.test(x))) return false;
  return a as (string | null)[];
}

export function safeDecode(seg: string): string | null { try { return decodeURIComponent(seg); } catch { return null; } }

export function createApp(d: AppDeps) {
  const rid = d.requestId ?? (() => crypto.randomUUID());
  const now = d.now ?? (() => Date.now());

  const gates = (...g: Gate[]): Gate => g.find(x => !x.ok) ?? { ok: true };
  const fromGate = (g: Gate): [number, string, Json] => (g.ok ? [200, 'OK', {}] : [g.status, g.code, {}]);
  const sourceFail = (f: SourceFail): [number, string, Json] => {
    switch (f.kind) {
      case 'MISSING': return [503, 'SNAPSHOT_SOURCE_MISSING', { missing: f.missing }];
      case 'UNAVAILABLE': return [503, 'DATA_UNAVAILABLE', { reason: f.reason }];          // distinct from AUTH_UNAVAILABLE
      case 'AUTH_REJECTED': return [401, 'AUTH_REJECTED', {}];
      case 'ACCESS_REVOKED': return [403, 'ACCESS_CHANGED', {}];                              // DB refused after the principal check
      case 'SLICE_DISABLED': return [404, 'ROUTE_NOT_FOUND', {}];
    }
  };
  const NOT_AVAILABLE: [number, string, Json] = [404, 'NOT_AVAILABLE', {}];
  const readGate = (p: Principal): Gate => gates(requireActive(p), requireCapability(p, 'sku.general.read', d.capabilities));
  const writeGate = (p: Principal, cap: Capability): Gate => gates(requireActive(p), requireCapability(p, cap, d.capabilities));
  const viewer = (p: Principal) => ({ capabilities: capabilitiesOf(p, d.capabilities) });
  async function shared(token: string): Promise<{ ok: true; ix: SharedIndexes; rev: string } | { ok: false; out: [number, string, Json] }> {
    const r = await d.skus.loadShared(token);                // per request; no cache (revocation is immediate)
    return r.ok ? { ok: true, ix: buildShared(r.snapshot), rev: r.revision } : { ok: false, out: sourceFail(r) };
  }
  const textParam = (q: Map<string, string>, k: string): string | null | false => {
    const v = q.get(k); if (v === undefined) return null;
    return v.length > TEXT_PARAM_MAX || CTRL.test(v) ? false : v;
  };
  type Feat = ReturnType<typeof featureFor> | ReturnType<typeof skuFeature>;
  const withRev = (rev: string, o: [number, string, Json]): [number, string, Json] => [o[0], o[1], { ...o[2], source_revision: rev }];
  const featureOut = (r: Feat): [number, string, Json] => {
    switch (r.state) {
      case 'FOUND': return [200, 'FOUND', { item: r.item }];
      case 'NOT_SET': return [200, 'FEATURE_NOT_SET', { series_id: r.seriesId, language: r.language, item: null }];
      case 'AMBIGUOUS': return [409, 'FEATURE_AMBIGUOUS', { series_id: r.seriesId, language: r.language }];
      case 'SERIES_NOT_AVAILABLE': return [404, 'SERIES_NOT_AVAILABLE', {}];
      case 'SERIES_QUARANTINED': return [409, 'SERIES_QUARANTINED', { reasons: r.reasons }];
      case 'LANGUAGE_INVALID': return [400, 'LANGUAGE_INVALID', {}];
      case 'SKU_QUARANTINED': return [409, 'DATA_QUARANTINED', { reasons: r.reasons }];
      case 'SKU_NOT_AVAILABLE': return NOT_AVAILABLE;
      case 'SERIES_NOT_ASSIGNED': return [200, 'SERIES_NOT_ASSIGNED', { item: null }];
    }
  };

  const routes: RouteDef[] = [
    { name: 'GET /api/me', method: 'GET', re: /^\/api\/me$/, allowed: [], required: [],
      run: async c => [200, 'OK', { state: 'OK', user_id: c.principal.userId, status: c.principal.status, roles: c.principal.roles.filter(isKmRole),
        unknown_role_count: c.principal.roles.filter(r => !isKmRole(r)).length, site_ids: c.principal.siteIds, access_revision: c.principal.revision }] },
    { name: 'GET /api/sites', method: 'GET', re: /^\/api\/sites$/, allowed: [], required: [],
      run: async c => {
        const g = requireActive(c.principal); if (!g.ok) return fromGate(g);
        return [200, c.principal.siteIds.length ? 'OK' : 'OK_EMPTY', { items: c.principal.siteIds.map(id => ({ marketplace_id: id })) }];
      } },
    { name: 'GET /api/sku-details', method: 'GET', re: /^\/api\/sku-details$/, allowed: ['q', 'category', 'lifecycle', 'inventory_condition', 'sort', 'limit', 'cursor', 'categories', 'lifecycle_groups', 'series_ids', 'content_language'], required: [],
      run: async c => {
        const g = readGate(c.principal); if (!g.ok) return fromGate(g);
        const q = textParam(c.query, 'q'), cat = textParam(c.query, 'category'), life = textParam(c.query, 'lifecycle');
        if (q === false || cat === false || life === false) return [400, 'PARAM_INVALID', {}];
        const cond = c.query.get('inventory_condition');
        if (cond !== undefined && cond !== 'NEW' && cond !== 'LIKE_NEW') return [400, 'PARAM_INVALID', { param: 'inventory_condition' }];
        const sort = c.query.get('sort') ?? 'sku';
        if (sort !== 'sku' && sort !== 'product_name') return [400, 'SORT_NOT_SUPPORTED', { supported: ['sku', 'product_name'] }];
        const lim = c.query.get('limit') ?? '50';
        if (!/^[0-9]{1,3}$/.test(lim) || Number(lim) < 1 || Number(lim) > 100) return [400, 'PARAM_INVALID', { param: 'limit' }];
        const cats = multiParam(c.query.get('categories'), false), sids = multiParam(c.query.get('series_ids'), true), lgs = multiParam(c.query.get('lifecycle_groups'), false);
        if (cats === false) return [400, 'PARAM_INVALID', { param: 'categories' }];
        if (sids === false) return [400, 'PARAM_INVALID', { param: 'series_ids' }];
        if (lgs === false || (lgs && lgs.some(g => g === null || !isGroup(g)))) return [400, 'PARAM_INVALID', { param: 'lifecycle_groups' }];
        const cl = c.query.get('content_language');
        let contentLanguage: string | null = null;
        if (cl !== undefined) { const l = canonicalLanguage(cl); if (!l.ok) return [400, 'LANGUAGE_INVALID', { param: 'content_language' }]; contentLanguage = l.value; }
        const sq: SkuQuery = { q, category: cat, lifecycle: life, condition: cond ?? null, sort, limit: Number(lim), cursor: c.query.get('cursor') ?? null,
          categories: cats as string[] | null, lifecycleGroups: lgs as LifecycleGroup[] | null, seriesIds: sids ? sids.map(x => x === null ? '\u0000' : x) : null, contentLanguage };
        const s = await shared(c.token); if (!s.ok) return s.out;
        const r = listSkus(s.ix, sq, s.rev);
        if (!r.ok) return r.code === 'CURSOR_STALE' ? withRev(s.rev, [409, 'CURSOR_STALE', {}]) : [400, r.code, {}];
        return withRev(s.rev, [200, 'LIST', { items: r.items, page: r.page, quarantined: r.quarantined, blank_id_rows: r.blankIdRows, viewer: viewer(c.principal) }]);
      } },
    { name: 'GET /api/sku-filter-options', method: 'GET', re: /^\/api\/sku-filter-options$/, allowed: [], required: [],
      run: async c => {
        const g = readGate(c.principal); if (!g.ok) return fromGate(g);
        const s = await shared(c.token); if (!s.ok) return s.out;
        const o = skuFilterOptions(s.ix);
        return withRev(s.rev, [200, 'OPTIONS', { category: o.category, lifecycle: o.lifecycle, blank: o.blank, total: o.total,
          lifecycle_groups: o.lifecycleGroups, series: o.series, no_series: o.noSeries, viewer: viewer(c.principal) }]);
      } },
    { name: 'GET /api/sku-details/:id/product-feature', method: 'GET', re: /^\/api\/sku-details\/([^/]+)\/product-feature$/, allowed: ['language'], required: ['language'],
      run: async c => {
        const g = readGate(c.principal); if (!g.ok) return fromGate(g);
        if (!canonicalLanguage(c.query.get('language')).ok) return [400, 'LANGUAGE_INVALID', {}];
        const s = await shared(c.token); if (!s.ok) return s.out;
        return withRev(s.rev, featureOut(skuFeature(s.ix, c.params[0] ?? '', c.query.get('language') ?? '')));
      } },
    { name: 'GET /api/sku-details/:id', method: 'GET', re: /^\/api\/sku-details\/([^/]+)$/, allowed: [], required: [],
      run: async c => {
        const g = readGate(c.principal); if (!g.ok) return fromGate(g);
        const s = await shared(c.token); if (!s.ok) return s.out;
        const r = skuDetail(s.ix, c.params[0] ?? '');
        return withRev(s.rev, r.state === 'FOUND' ? [200, 'FOUND', { item: r.item }] : r.state === 'QUARANTINED' ? [409, 'DATA_QUARANTINED', { reasons: r.reasons }] : NOT_AVAILABLE);
      } },
    { name: 'GET /api/product-features/languages', method: 'GET', re: /^\/api\/product-features\/languages$/, allowed: ['series_id'], required: ['series_id'],
      run: async c => {
        const g = readGate(c.principal); if (!g.ok) return fromGate(g);
        const sid = textParam(c.query, 'series_id'); if (!sid || !sid.trim()) return [400, 'PARAM_INVALID', { param: 'series_id' }];
        const s = await shared(c.token); if (!s.ok) return s.out;
        const r = featureLanguages(s.ix, sid);
        return withRev(s.rev, r.state === 'OK' ? [200, 'OK', { series_id: r.seriesId, languages: r.languages }] : r.state === 'SERIES_QUARANTINED' ? [409, 'SERIES_QUARANTINED', { reasons: r.reasons }] : [404, 'SERIES_NOT_AVAILABLE', {}]);
      } },
    { name: 'GET /api/product-features', method: 'GET', re: /^\/api\/product-features$/, allowed: ['series_id', 'language'], required: ['series_id', 'language'],
      run: async c => {
        const g = readGate(c.principal); if (!g.ok) return fromGate(g);
        const sid = textParam(c.query, 'series_id'); if (!sid || !sid.trim()) return [400, 'PARAM_INVALID', { param: 'series_id' }];
        if (!canonicalLanguage(c.query.get('language')).ok) return [400, 'LANGUAGE_INVALID', {}];
        const s = await shared(c.token); if (!s.ok) return s.out;
        return withRev(s.rev, featureOut(featureFor(s.ix, sid, c.query.get('language') ?? '')));
      } },
  ];
  if (d.writes) {
    const store = d.writes;
    const commit = async <T extends object>(c: Ctx, method: string, path: string, fn: Parameters<WriteStore['transact']>[3], ok: [number, string]): Promise<[number, string, Json]> => {
      const out = await store.transact(c.principal.userId, c.idem, fingerprint(method, path, c.body), fn) as StoreOutcome<T>;
      switch (out.kind) {
        case 'COMMITTED': return [ok[0], ok[1], { result: out.result, source_revision: out.revision, replayed: out.replayed }];
        case 'REFUSED': return [out.status, out.code, { ...(out.problems ? { problems: out.problems } : {}), ...(out.extra ?? {}) }];
        case 'KEY_REUSED': return [409, 'IDEMPOTENCY_KEY_REUSED', {}];
        case 'UNAVAILABLE': return [503, 'WRITE_NOT_COMMITTED', { reason: out.reason }];
      }
    };
    const pre = (c: Ctx, cap: Capability, kind: WriteKind): [number, string, Json] | null => {
      const g = writeGate(c.principal, cap); if (!g.ok) return fromGate(g);
      const b = bodyGate(kind, c.body); return b ? [b.status, b.code, b.problems ? { problems: b.problems } : {}] : null;
    };
    routes.push(
      { name: 'POST /api/sku-details', method: 'POST', write: true, re: /^\/api\/sku-details$/, allowed: [], required: [],
        run: async c => pre(c, 'sku.general.write', 'create') ?? commit(c, 'POST', '/api/sku-details', createSkuTx(c.body as Record<string, unknown>), [201, 'SKU_CREATED']) },
      { name: 'PATCH /api/sku-details/:id', method: 'PATCH', write: true, re: /^\/api\/sku-details\/([^/]+)$/, allowed: [], required: [],
        run: async c => pre(c, 'sku.general.write', 'patch') ?? commit(c, 'PATCH', '/api/sku-details/' + (c.params[0] ?? ''), patchSkuTx(c.params[0] ?? '', c.body as Record<string, unknown>), [200, 'SKU_UPDATED']) },
      { name: 'PUT /api/product-features', method: 'PUT', write: true, re: /^\/api\/product-features$/, allowed: [], required: [],
        run: async c => pre(c, 'sku.feature.write', 'feature') ?? commit(c, 'PUT', '/api/product-features', putFeatureTx(c.body as Record<string, unknown>), [200, 'FEATURE_SAVED']) },
      { name: 'PATCH /api/product-series/:id', method: 'PATCH', write: true, re: /^\/api\/product-series\/([^/]+)$/, allowed: [], required: [],
        run: async c => pre(c, 'sku.general.write', 'rename') ?? commit(c, 'PATCH', '/api/product-series/' + (c.params[0] ?? ''), renameSeriesTx(c.params[0] ?? '', c.body as Record<string, unknown>), [200, 'SERIES_RENAMED']) },
      { name: 'GET /api/product-series/:id/rename-preview', method: 'GET', re: /^\/api\/product-series\/([^/]+)\/rename-preview$/, allowed: [], required: [],
        run: async c => {
          const g = writeGate(c.principal, 'sku.general.write'); if (!g.ok) return fromGate(g);
          const snap = await d.skus.loadShared(c.token); if (!snap.ok) return sourceFail(snap);
          const p = seriesRenamePreview(snap.snapshot.product_series, snap.snapshot.sku_details, c.params[0] ?? '');
          return withRev(snap.revision, p ? [200, 'RENAME_PREVIEW', { preview: p }] : [404, 'SERIES_NOT_AVAILABLE', {}]);
        } },
    );
  }
  const REDEEM = /^\/api\/redeem$/;
  const PATHS = routes.map(r => r.re).concat([REDEEM]);
  const methodsFor = (path: string): Method[] => [...new Set(routes.filter(r => r.re.test(path)).map(r => r.method))];

  function respond(status: number, code: string, body: Json, id: string, origin: string | null, extra: Record<string, string> = {}): Response {
    const h: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Request-Id': id, 'X-Content-Type-Options': 'nosniff', ...extra };
    if (origin) { h['Access-Control-Allow-Origin'] = origin; h['Vary'] = 'Origin'; }
    return new Response(status === 204 ? null : JSON.stringify({ ok: status >= 200 && status < 300, code, request_id: id, ...body }), { status, headers: h });
  }

  function principalFailure(r: Exclude<ResolveResult, { kind: 'principal' }>, routeName: string): [number, string, Json] {
    switch (r.kind) {
      case 'unauthenticated': return [401, r.reason === 'TOKEN_REJECTED' ? 'AUTH_REJECTED' : r.reason, {}];
      case 'forbidden': return [403, 'UPSTREAM_FORBIDDEN', {}];
      case 'unavailable': return [503, 'AUTH_UNAVAILABLE', { reason: r.reason }];     // not a decision; no shared-password fallback
      case 'not_provisioned': return routeName === 'GET /api/me' ? [200, 'NOT_PROVISIONED', { state: 'NOT_PROVISIONED' }] : [403, 'NOT_PROVISIONED', {}];
    }
  }

  async function handle(req: Request, meta: RequestMeta = {}): Promise<Response> {
    const t0 = now(), id = rid();
    let routeName = 'UNMATCHED';
    const finish = (status: number, code: string, body: Json, origin: string | null, extra?: Record<string, string>) => {
      d.logger.access({ requestId: id, method: req.method, route: routeName, status, code, ms: now() - t0 });
      return respond(status, code, body, id, origin, extra);
    };
    const url = new URL(req.url);
    const originHdr = req.headers.get('origin');
    if (originHdr !== null && !d.allowedOrigins.includes(originHdr)) return finish(403, 'ORIGIN_NOT_ALLOWED', {}, null);
    const origin = originHdr;
    const path = url.pathname;
    if (!PATHS.some(re => re.test(path))) return finish(404, 'ROUTE_NOT_FOUND', {}, origin);
    const isRedeem = REDEEM.test(path);
    const allow = isRedeem ? 'POST, OPTIONS' : methodsFor(path).concat(['OPTIONS' as Method]).join(', ');
    if (req.method === 'OPTIONS') {
      if (!origin) return finish(400, 'PREFLIGHT_WITHOUT_ORIGIN', {}, null);
      return finish(204, 'PREFLIGHT', {}, origin, { 'Access-Control-Allow-Methods': allow, 'Access-Control-Allow-Headers': d.writes ? 'Authorization, Content-Type, Idempotency-Key' : 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' });
    }
    const route = isRedeem ? null : routes.find(r => r.re.test(path) && r.method === req.method) ?? null;
    if ((isRedeem && req.method !== 'POST') || (!isRedeem && !route)) return finish(405, 'METHOD_NOT_ALLOWED', {}, origin, { Allow: allow });
    routeName = isRedeem ? 'POST /api/redeem' : (route?.name ?? 'UNMATCHED');
    for (const k of url.searchParams.keys()) if (TOKEN_QUERY_KEYS.includes(k.toLowerCase())) return finish(400, 'TOKEN_IN_URL_REJECTED', {}, origin);
    if (req.method === 'GET' && (meta.bodyBytesOnGet ?? 0) > 0) return finish(400, 'BODY_NOT_ALLOWED', {}, origin);

    // query: no duplicates, no identity-bearing params, only the route's own params
    const query = new Map<string, string>();
    for (const [k, v] of url.searchParams) {
      if (query.has(k)) return finish(400, 'PARAM_DUPLICATED', { param: k }, origin);
      if (IDENTITY_PARAMS.includes(k)) return finish(400, 'IDENTITY_PARAM_REJECTED', { param: k }, origin);
      if (isRedeem || !route?.allowed.includes(k)) return finish(400, 'PARAM_NOT_ALLOWED', { param: k }, origin);
      query.set(k, v);
    }
    if (route) for (const k of route.required) if (!query.has(k)) return finish(400, 'PARAM_REQUIRED', { param: k }, origin);

    // path ids: decoded exactly once
    const params: string[] = [];
    if (route) {
      const m = route.re.exec(path) ?? [];
      for (const seg of m.slice(1)) { const v = seg === undefined ? null : safeDecode(seg); if (v === null || v === '') return finish(400, 'PATH_ENCODING_INVALID', {}, origin); params.push(v); }
    }

    // credential: Authorization header only
    const auth = req.headers.get('authorization');
    if (auth === null) return finish(401, 'AUTH_REQUIRED', {}, origin);
    const mm = /^Bearer ([^\s]+)$/.exec(auth);
    const token = mm?.[1];
    if (!token || !TOKEN_RE.test(token) || token.length > 8192) return finish(401, 'AUTH_MALFORMED', {}, origin);

    if (isRedeem) {
      const text = await req.text();
      if (text.trim() !== '' && text.trim() !== '{}') return finish(400, 'BODY_NOT_ALLOWED', {}, origin);
      const r = await d.principals.redeem(token);
      switch (r.kind) {
        case 'redeemed': return finish(200, 'REDEEMED', {}, origin);
        case 'refused': return finish(r.code === 'AUTH_REQUIRED' ? 401 : r.code === 'ALREADY_PROVISIONED' ? 409 : 403, r.code, {}, origin);
        case 'unauthenticated': return finish(401, 'AUTH_REJECTED', {}, origin);
        case 'forbidden': return finish(403, 'UPSTREAM_FORBIDDEN', {}, origin);
        case 'unavailable': return finish(503, 'AUTH_UNAVAILABLE', { reason: r.reason }, origin);
      }
    }
    const pr = await d.principals.resolve(token);           // per request, never cached
    if (pr.kind !== 'principal') { const [s, c, b] = principalFailure(pr, routeName); return finish(s, c, b, origin); }
    if (!route) return finish(404, 'ROUTE_NOT_FOUND', {}, origin);
    // C0 writes: JSON body (<= 32 KB) + Idempotency-Key, both checked BEFORE any store access; the actor is the principal only.
    let body: unknown = null, idem = '';
    if (route.write) {
      const k = req.headers.get('idempotency-key');
      if (k === null || !IDEMPOTENCY_KEY_RE.test(k)) return finish(400, 'IDEMPOTENCY_KEY_REQUIRED', {}, origin);
      idem = k;
      const ct = (req.headers.get('content-type') ?? '').toLowerCase();
      if (!/^application\/json(\s*;\s*charset=utf-8)?$/.test(ct)) return finish(415, 'JSON_REQUIRED', {}, origin);
      const text = await req.text();
      if (new TextEncoder().encode(text).length > WRITE_BODY_MAX) return finish(413, 'BODY_TOO_LARGE', {}, origin);
      try { body = JSON.parse(text); } catch { return finish(400, 'BODY_INVALID_JSON', {}, origin); }
    }
    let out: [number, string, Json];
    try { out = await route.run({ token, principal: pr.principal, params, query, body, idem }); }
    catch { out = [500, 'INTERNAL_ERROR', {}]; }                // no exception text is returned
    return finish(out[0], out[1], out[2], origin);
  }
  return { handle };
}
