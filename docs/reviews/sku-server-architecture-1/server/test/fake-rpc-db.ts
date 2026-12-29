// A STRICT fake of the db/0005 page functions behind PostgREST (injected fetch; no socket, no network, no database).
// It models what 0005 + the 0005 revision triggers promise, and nothing more:
//   * each call is atomic: the revision and the page rows come from the same state (one SQL statement = one snapshot);
//   * every committed write bumps the revision (the statement-level triggers on all three tables);
//   * p_revision given and different from the current revision -> {status:'REVISION_CHANGED'} and NO rows;
//   * caller not an SKU general reader -> {status:'NOT_READABLE'}; revision row absent -> {status:'REVISION_MISSING'};
//   * rows: keyset over the primary key (C-collation order == JS code-unit order for the synthetic ids), projected to
//     EXACTLY the GENERAL column list (like the explicit jsonb_build_object in 0005), total = rows visible now.
// `between(callIndex, url)` runs BEFORE a call is answered, so a test can commit a write between two pages.
// `writeNoBump` models a writer that bypasses the trigger (session_replication_role = replica / DISABLE TRIGGER): it is
// used ONLY to document that the guarantee depends on trigger coverage (LIM01), never as an accepted behaviour.
// This is a contract model, NOT a PostgreSQL / Supabase / RLS acceptance (db/SQL-TEST-PLAN.md T10-T14: NOT_RUN).
import type { GetLike } from '../src/sku-source-supabase.ts';
import { PAGE_FUNCTION } from '../src/sku-source-supabase.ts';
import { PK, selectList } from '../src/contract/projection.ts';
import type { ActiveTable } from '../src/contract/projection.ts';

export const RPC_BASE = 'https://synref0001.supabase.co';
export const RPC_TOKEN = 'syn-user-token-1';
export const RPC_ANON = 'syn-anon-public';
type R = Record<string, unknown>;
export interface FakeDb {
  tables: Record<ActiveTable, R[]>;
  revision: number | null;          // null = revision row missing
  readable: boolean;
}
export interface FakeOpts {
  cap?: number;                     // server-side row cap below p_limit (models a max-rows setting)
  status?: number; body?: string;   // fixed HTTP answer
  throwErr?: 'network' | 'hang';
  repeatId?: boolean;               // a later page repeats the first row (broken keyset)
  badTotal?: number;                // reported total differs from rows visible
  totalDrift?: boolean;             // total changes between pages of one revision (fake bug)
  noRevision?: boolean;             // OK answer without revision
  otherRevision?: boolean;          // answers a different revision instead of REVISION_CHANGED (fake bug)
  extraColumn?: string;             // adds one key to every row (e.g. a price column a wrong body would add)
  dropColumn?: string;              // removes one key from every row
  between?: (i: number, url: string, db: FakeDb, w: Writer) => void;
}
export interface Writer { write(f: (t: Record<ActiveTable, R[]>) => void): void; writeNoBump(f: (t: Record<ActiveTable, R[]>) => void): void }

export function fakeDb(data: Record<string, R[]>, revision: number | null = 1): FakeDb {
  const pick = (t: ActiveTable) => (data[t] ?? []).map(r => ({ ...r }));
  return { tables: { sku_details: pick('sku_details'), product_series: pick('product_series'), product_features: pick('product_features') }, revision, readable: true };
}

export function fakeRpc(db: FakeDb, o: FakeOpts = {}) {
  const log: { url: string; headers: Record<string, string>; answer: string }[] = [];
  const w: Writer = {
    write(f) { f(db.tables); if (db.revision !== null) db.revision += 1; },
    writeNoBump(f) { f(db.tables); },
  };
  const FN = Object.fromEntries(Object.entries(PAGE_FUNCTION).map(([t, fn]) => [fn, t])) as Record<string, ActiveTable>;
  let totalCalls = 0;
  const f: GetLike = async (url, init) => {
    const i = totalCalls++;
    if (o.between) o.between(i, url, db, w);
    const rec = (answer: string) => log.push({ url, headers: init.headers, answer });
    if (o.throwErr === 'network') { rec('THROW'); throw new TypeError('fetch failed'); }
    if (o.throwErr === 'hang') { rec('HANG'); return new Promise<Response>((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))); }
    if (o.status) { rec('HTTP ' + o.status); return new Response(o.body ?? '{"code":"X"}', { status: o.status }); }
    if (init.method !== 'GET') { rec('405'); return new Response('{}', { status: 405 }); }
    if (init.headers['Authorization'] !== 'Bearer ' + RPC_TOKEN || init.headers['apikey'] !== RPC_ANON) { rec('401'); return new Response('{"code":"PGRST301"}', { status: 401 }); }
    if (url.includes(RPC_TOKEN)) throw new Error('token must never be in the URL');
    const u = new URL(url);
    const m = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(u.pathname);
    const t = m ? FN[m[1] as string] : undefined;
    if (!t) { rec('404'); return new Response('{"code":"PGRST202","message":"function not found"}', { status: 404 }); }
    for (const k of u.searchParams.keys()) if (!['p_limit', 'p_after', 'p_revision'].includes(k)) { rec('400'); return new Response('{"code":"PGRST202"}', { status: 400 }); }
    const limit = Number(u.searchParams.get('p_limit'));
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) { rec('400'); return new Response('{"code":"22023"}', { status: 400 }); }
    const json = (b: unknown, tag: string) => { rec(tag); return new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } }); };
    if (!db.readable) return json({ status: 'NOT_READABLE' }, 'NOT_READABLE');
    if (db.revision === null) return json({ status: 'REVISION_MISSING' }, 'REVISION_MISSING');
    const cur = String(db.revision);
    const pr = u.searchParams.get('p_revision');
    if (pr !== null && pr !== cur && !o.otherRevision) return json({ status: 'REVISION_CHANGED', revision: cur }, 'REVISION_CHANGED');
    const pk = PK[t]; const after = u.searchParams.get('p_after');
    let all = [...db.tables[t]].sort((a, b) => String(a[pk]) < String(b[pk]) ? -1 : String(a[pk]) > String(b[pk]) ? 1 : 0);
    const total = all.length;
    if (after !== null) all = all.filter(r => String(r[pk]) > after);
    let page = all.slice(0, Math.min(limit, o.cap ?? Infinity));
    if (o.repeatId && after !== null && db.tables[t].length) page = [db.tables[t][0] as R, ...page];
    const cols = selectList(t);
    const rows = page.map(r => {
      const x: R = Object.fromEntries(cols.map(c => [c, r[c] ?? null]));
      if (o.extraColumn) x[o.extraColumn] = '771.11';
      if (o.dropColumn) delete x[o.dropColumn];
      return x;
    });
    const body: R = { status: 'OK', total: o.badTotal ?? (o.totalDrift && after !== null ? total + 1 : total), rows };
    if (!o.noRevision) body['revision'] = cur;     // with otherRevision the DB answers cur although p_revision differed
    return json(body, 'OK ' + t + ' rev=' + cur + ' n=' + rows.length);
  };
  return { f, log, w };
}
