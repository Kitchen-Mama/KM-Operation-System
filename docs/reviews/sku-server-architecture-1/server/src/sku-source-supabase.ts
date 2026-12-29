// Supabase (PostgREST) source — WRITTEN, NOT RUN against a database. Dev integration needs an approved Dev project (A4)
// with db/0001 -> 0002 v4 -> 0004 -> 0005 applied, in that order (db/APPLY-ORDER.md).
//
// SKU-DEV-INTEGRATION-PACK-1 replaces the SOURCE-2 base-table reader (several independent GETs + an exact count; Codex
// ADS2-I01 showed a count-preserving update between pages was returned as ok:true with mixed generations).
//
// Contract:
//   * reads ONLY through the three db/0005 page functions (km_sku_details_page / km_product_series_page /
//     km_product_features_page). Each is SECURITY INVOKER (the caller's RLS + column grants apply) and is ONE SQL
//     statement that reads the source revision and the page rows under the same snapshot. Called with PostgREST GET
//     /rest/v1/rpc/<fn>?p_limit=&p_after=&p_revision= (STABLE functions; no request body).
//   * ALWAYS the caller's token (Authorization: Bearer) + the public anon key. Never a service-role key.
//   * the first page of an attempt fixes revision R; every later page (all three tables) passes p_revision=R and the DB
//     answers REVISION_CHANGED instead of rows when a writer committed in between. The attempt is then discarded whole
//     and restarted, at most `maxAttempts` times, within `readBudgetMs`; after that the read FAILS (SOURCE_CHANGING).
//     Nothing from a discarded attempt is ever returned.
//   * every row must carry EXACTLY the GENERAL column list of its table (contract/projection.ts) — a missing or an extra
//     key (e.g. a price column a wrong function body would add) is BAD_RESPONSE. The column allowlist is enforced in
//     the SQL (explicit jsonb_build_object, column grants) AND here.
//   * per table: total (same revision, same statement as the rows) must equal the rows received; a page that repeats
//     an id, a total that changes inside one revision, or a short read -> refused. total above maxRows -> SOURCE_TOO_LARGE.
//   * NOT_READABLE from the DB (session ended / suspended / role revoked since the principal check) -> ACCESS_REVOKED,
//     never an empty list. REVISION_MISSING -> refused (consistency unprovable).
//   * No user input is ever put in a call: search / filter / sort / paging of the PAGE happen in the read model.
import type { Row, SharedSnapshot, ListingSnapshot } from './integrity.ts';
import type { SkuSource, SourceFail, SourceFailReason, SourceRevision } from './sku-source.ts';
import { REVISION_RE } from './sku-source.ts';
import type { ActiveTable } from './contract/projection.ts';
import { PK, selectList } from './contract/projection.ts';

export type GetLike = (url: string, init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export interface SupabaseSourceOptions {
  readonly supabaseUrl: string; readonly anonKey: string; readonly timeoutMs: number; readonly fetch: GetLike;
  readonly pageSize: number; readonly maxRows: number;
  /** total attempts when the revision changes mid-read (1-5). Default 3. */
  readonly maxAttempts?: number;
  /** overall budget for one loadShared, all attempts included. Default 4 x timeoutMs. */
  readonly readBudgetMs?: number;
  readonly now?: () => number;
}

/** The ONLY functions this source calls (fixed allowlist; db/0005 defines exactly these). */
export const PAGE_FUNCTION: Readonly<Record<ActiveTable, string>> = Object.freeze({
  sku_details: 'km_sku_details_page', product_series: 'km_product_series_page', product_features: 'km_product_features_page',
});
const ORDER: readonly ActiveTable[] = ['sku_details', 'product_series', 'product_features'];

type PageOk = { status: 'OK'; revision: SourceRevision; total: number; rows: Row[] };
type PageResult = PageOk | { status: 'REVISION_CHANGED' } | SourceFail;
class Restart { }

export function createSupabaseSkuSource(o: SupabaseSourceOptions): SkuSource {
  const attempts = o.maxAttempts ?? 3;
  if (!(Number.isInteger(attempts) && attempts >= 1 && attempts <= 5)) throw new Error('maxAttempts must be 1-5');
  const now = o.now ?? (() => Date.now());
  const budget = o.readBudgetMs ?? o.timeoutMs * 4;
  const fail = (reason: SourceFailReason): SourceFail => ({ ok: false, kind: 'UNAVAILABLE', reason });

  async function page(token: string, t: ActiveTable, after: string | null, revision: SourceRevision | null, deadline: number): Promise<PageResult> {
    const left = deadline - now();
    if (left <= 0) return fail('TIMEOUT');
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), Math.min(o.timeoutMs, left));
    const qs = new URLSearchParams({ p_limit: String(o.pageSize) });
    if (after !== null) qs.set('p_after', after);
    if (revision !== null) qs.set('p_revision', revision);
    const url = o.supabaseUrl + '/rest/v1/rpc/' + PAGE_FUNCTION[t] + '?' + qs.toString();
    const headers: Record<string, string> = { apikey: o.anonKey, Authorization: 'Bearer ' + token, Accept: 'application/json' };
    let res: Response;
    try { res = await o.fetch(url, { method: 'GET', headers, signal: ctl.signal }); }
    catch { clearTimeout(timer); return fail(ctl.signal.aborted ? 'TIMEOUT' : 'NETWORK'); }
    try {
      if (res.status === 401) return { ok: false, kind: 'AUTH_REJECTED' };
      if (res.status === 403) return fail('UPSTREAM_FORBIDDEN');
      if (res.status >= 500) return fail('UPSTREAM_5XX');
      if (res.status !== 200) return fail('UPSTREAM_REJECTED');               // e.g. 404 function missing, 400 bad args
      let body: unknown;
      try { body = JSON.parse(await res.text()); } catch { return fail('BAD_RESPONSE'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('BAD_RESPONSE');
      const b = body as Record<string, unknown>;
      switch (b['status']) {
        case 'REVISION_CHANGED': return { status: 'REVISION_CHANGED' };
        case 'NOT_READABLE': return { ok: false, kind: 'ACCESS_REVOKED' };
        case 'REVISION_MISSING': return fail('REVISION_MISSING');
        case 'OK': break;
        default: return fail('BAD_RESPONSE');
      }
      const rev = b['revision'], total = b['total'], rows = b['rows'];
      if (typeof rev !== 'string' || !REVISION_RE.test(rev)) return fail('BAD_RESPONSE');
      if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) return fail('BAD_RESPONSE');
      if (!Array.isArray(rows)) return fail('BAD_RESPONSE');
      if (revision !== null && rev !== revision) return fail('BAD_RESPONSE');   // the DB must refuse, never answer another revision
      const cols = selectList(t);
      for (const r of rows) {
        if (!r || typeof r !== 'object' || Array.isArray(r)) return fail('BAD_RESPONSE');
        const keys = Object.keys(r);
        if (keys.length !== cols.length || keys.some(k => !cols.includes(k))) return fail('BAD_RESPONSE');   // exact allowlist
      }
      return { status: 'OK', revision: rev, total, rows: rows as Row[] };
    } catch { return fail(ctl.signal.aborted ? 'TIMEOUT' : 'NETWORK'); }
    finally { clearTimeout(timer); }
  }

  // One attempt: every page of every table at one revision. Throws Restart when the DB reports REVISION_CHANGED.
  async function attempt(token: string, deadline: number): Promise<{ ok: true; snapshot: SharedSnapshot; revision: SourceRevision } | SourceFail> {
    let revision: SourceRevision | null = null;
    const out: Record<ActiveTable, Row[]> = { sku_details: [], product_series: [], product_features: [] };
    for (const t of ORDER) {
      const pk = PK[t]; const seen = new Set<string>(); let after: string | null = null; let total: number | null = null;
      for (let guard = 0; guard <= Math.ceil(o.maxRows / o.pageSize) + 1; guard++) {
        const p = await page(token, t, after, revision, deadline);
        if ('ok' in p) return p;
        if (p.status === 'REVISION_CHANGED') throw new Restart();
        if (revision === null) revision = p.revision;
        if (total === null) { total = p.total; if (total > o.maxRows) return fail('SOURCE_TOO_LARGE'); }
        else if (p.total !== total) return fail('BAD_RESPONSE');               // one revision cannot have two totals
        for (const r of p.rows) {
          const id = r[pk];
          if (typeof id !== 'string' || seen.has(id)) return fail('BAD_RESPONSE');   // keyset did not advance
          seen.add(id); after = id; out[t].push(r);
        }
        if (out[t].length > o.maxRows) return fail('SOURCE_TOO_LARGE');
        if (p.rows.length < o.pageSize) break;
      }
      if (total === null || out[t].length !== total) return fail('SOURCE_INCOMPLETE');
    }
    if (revision === null) return fail('BAD_RESPONSE');
    return { ok: true, snapshot: { sku_details: out.sku_details, product_series: out.product_series, product_features: out.product_features }, revision };
  }

  return {
    async loadShared(token: string): Promise<{ ok: true; snapshot: SharedSnapshot; revision: SourceRevision } | SourceFail> {
      const deadline = now() + budget;
      for (let i = 0; i < attempts; i++) {
        try { return await attempt(token, deadline); }
        catch (e) { if (!(e instanceof Restart)) throw e; }                       // discard the whole attempt
        if (now() >= deadline) return fail('TIMEOUT');
      }
      return fail('SOURCE_CHANGING');
    },
    async loadListings(): Promise<{ ok: true; snapshot: ListingSnapshot } | SourceFail> {
      return { ok: false, kind: 'SLICE_DISABLED' };        // listings are not wired in this slice (server-fixed)
    },
  };
}
