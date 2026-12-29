// Supabase source (db/0005 page RPCs) against a STRICT fake (test/fake-rpc-db.ts; injected fetch; no socket, no network,
// no database). SB01-SB10 keep the SOURCE-2 intents (re-targeted from base-table GETs to the page RPCs, see
// TEST-DISPOSITION.md); I01-I12 are the ADS2-I01 consistency cases; LIM01 documents the trigger-coverage dependency.
// This is a contract check, not a Supabase / PostgreSQL isolation / RLS acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseSkuSource, PAGE_FUNCTION } from '../src/sku-source-supabase.ts';
import type { GetLike } from '../src/sku-source-supabase.ts';
import { selectList } from '../src/contract/projection.ts';
import { createApp } from '../src/app.ts';
import { createMemoryPrincipalAdapter } from '../src/principal-memory.ts';
import { createMemorySkuSource } from '../src/sku-source-memory.ts';
import { createLogger } from '../src/redact.ts';
import { CAPS, ORIGIN, PRICE_MARKERS, rows, state, sku } from './fixtures.ts';
import { fakeDb, fakeRpc, RPC_ANON, RPC_BASE, RPC_TOKEN } from './fake-rpc-db.ts';
import type { FakeOpts } from './fake-rpc-db.ts';

const TOKEN = RPC_TOKEN;
const src = (f: GetLike, p: Partial<{ pageSize: number; maxRows: number; timeoutMs: number; maxAttempts: number; readBudgetMs: number; now: () => number }> = {}) =>
  createSupabaseSkuSource({ supabaseUrl: RPC_BASE, anonKey: RPC_ANON, timeoutMs: p.timeoutMs ?? 200, fetch: f, pageSize: p.pageSize ?? 2, maxRows: p.maxRows ?? 1000,
    ...(p.maxAttempts !== undefined ? { maxAttempts: p.maxAttempts } : {}), ...(p.readBudgetMs !== undefined ? { readBudgetMs: p.readBudgetMs } : {}), ...(p.now ? { now: p.now } : {}) });
const data = () => rows() as unknown as Record<string, Record<string, unknown>[]>;
const run = (o: FakeOpts = {}, db = fakeDb(data())) => { const k = fakeRpc(db, o); return { ...k, db }; };
const names = (r: Awaited<ReturnType<ReturnType<typeof src>['loadShared']>>) => r.ok ? r.snapshot.sku_details.map(x => String(x['product_name'])) : [];

test('SB01 multi-page read is complete; only the three page RPCs; Bearer + apikey; p_revision on every page after the first; token not in URL', async () => {
  const { f, log } = run();
  const r = await src(f).loadShared(TOKEN);
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.snapshot.sku_details.length, rows().sku_details.length); assert.equal(r.snapshot.product_features.length, 5); assert.equal(r.revision, '1'); }
  const fns = Object.values(PAGE_FUNCTION);
  log.forEach((e, i) => {
    const u = new URL(e.url);
    assert.ok(fns.includes(u.pathname.replace('/rest/v1/rpc/', '')), 'only page RPCs: ' + u.pathname);
    assert.equal(e.headers['Authorization'], 'Bearer ' + TOKEN); assert.equal(e.headers['apikey'], RPC_ANON); assert.ok(!e.url.includes(TOKEN));
    assert.equal(u.searchParams.has('p_revision'), i > 0, 'revision bound on every call after the first');
  });
  assert.ok(log.filter(e => e.url.includes('km_sku_details_page')).length >= 4, 'paged');
  assert.doesNotMatch(JSON.stringify(r), new RegExp(PRICE_MARKERS.join('|')));
});

test('SB02 server-side row cap shorter than pageSize -> SOURCE_INCOMPLETE, never a short "complete" table', async () => {
  assert.deepEqual(await src(run({ cap: 1 }).f, { pageSize: 3 }).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'SOURCE_INCOMPLETE' });
});

test('SB03 total disagrees with rows received -> SOURCE_INCOMPLETE; OK answer without a revision -> BAD_RESPONSE', async () => {
  assert.deepEqual(await src(run({ badTotal: 99 }).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'SOURCE_INCOMPLETE' });
  assert.deepEqual(await src(run({ noRevision: true }).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'BAD_RESPONSE' });
});

test('SB04 above maxRows -> SOURCE_TOO_LARGE (refused, not truncated)', async () => {
  assert.deepEqual(await src(run().f, { maxRows: 3 }).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'SOURCE_TOO_LARGE' });
});

test('SB05 upstream statuses: 401 AUTH_REJECTED, 403 FORBIDDEN, 400/404 REJECTED, 5xx, non-JSON / array / unknown status BAD_RESPONSE', async () => {
  const cases: [FakeOpts, unknown][] = [
    [{ status: 401 }, { ok: false, kind: 'AUTH_REJECTED' }],
    [{ status: 403 }, { ok: false, kind: 'UNAVAILABLE', reason: 'UPSTREAM_FORBIDDEN' }],
    [{ status: 400 }, { ok: false, kind: 'UNAVAILABLE', reason: 'UPSTREAM_REJECTED' }],
    [{ status: 404 }, { ok: false, kind: 'UNAVAILABLE', reason: 'UPSTREAM_REJECTED' }],
    [{ status: 503 }, { ok: false, kind: 'UNAVAILABLE', reason: 'UPSTREAM_5XX' }],
  ];
  for (const [o, want] of cases) assert.deepEqual(await src(run(o).f).loadShared(TOKEN), want, JSON.stringify(o));
  const bodies = ['<html>', '[]', '{"status":"MAYBE"}', '{"status":"OK","revision":"1","total":-1,"rows":[]}', '{"status":"OK","revision":"x1","total":0,"rows":[]}'];
  for (const b of bodies) assert.deepEqual(await src(async () => new Response(b, { status: 200 })).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'BAD_RESPONSE' }, b);
});

test('SB06 timeout and network failure are UNAVAILABLE (never AUTH, never empty data)', async () => {
  assert.deepEqual(await src(run({ throwErr: 'hang' }).f, { timeoutMs: 20 }).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'TIMEOUT' });
  assert.deepEqual(await src(run({ throwErr: 'network' }).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'NETWORK' });
});

test('SB07 a repeated id across pages (keyset broke) -> BAD_RESPONSE, not silently de-duplicated', async () => {
  assert.deepEqual(await src(run({ repeatId: true }).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'BAD_RESPONSE' });
});

test('SB08 exact column allowlist: an extra key (price / series_name) or a missing key in a row -> BAD_RESPONSE; unknown function -> 404 from the fake', async () => {
  for (const extra of ['msrp', 'series_name', 'summary']) assert.deepEqual(await src(run({ extraColumn: extra }).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'BAD_RESPONSE' }, extra);
  assert.deepEqual(await src(run({ dropColumn: 'product_manager' }).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'BAD_RESPONSE' });
  const { f } = run();
  const r = await f(RPC_BASE + '/rest/v1/rpc/km_sku_everything?p_limit=2', { method: 'GET', headers: { apikey: RPC_ANON, Authorization: 'Bearer ' + TOKEN }, signal: new AbortController().signal });
  assert.equal(r.status, 404);
  assert.deepEqual(selectList('product_series'), ['series_id', 'series']);
});

test('SB09 listings are SLICE_DISABLED in the real source; it never calls anything', async () => {
  const { f, log } = run();
  assert.deepEqual(await src(f).loadListings(TOKEN), { ok: false, kind: 'SLICE_DISABLED' });
  assert.equal(log.length, 0);
});

test('SB10 end to end: app over the RPC source == app over the memory source, byte for byte, for every active route', async () => {
  const st = state(); st.sessions[TOKEN] = { userId: 'U_A', alive: true };
  const memApp = createApp({ principals: createMemoryPrincipalAdapter(st), skus: createMemorySkuSource(rows()), capabilities: CAPS, allowedOrigins: [ORIGIN], logger: createLogger(() => {}), requestId: () => 'req', now: () => 0 });
  const st2 = state(); st2.sessions[TOKEN] = { userId: 'U_A', alive: true };
  const supApp = createApp({ principals: createMemoryPrincipalAdapter(st2), skus: src(run().f), capabilities: CAPS, allowedOrigins: [ORIGIN], logger: createLogger(() => {}), requestId: () => 'req', now: () => 0 });
  const paths = ['/api/sku-details', '/api/sku-details?sort=product_name&limit=2', '/api/sku-details/SKU1', '/api/sku-details/SKU3', '/api/sku-details/SKU_BAD',
    '/api/sku-details/SKU1/product-feature?language=en', '/api/product-features?series_id=SER2&language=en', '/api/product-features/languages?series_id=SER1',
    '/api/product-features?series_id=SER1&language=fr'];
  for (const p of paths) {
    const a = await memApp.handle(new Request('http://127.0.0.1:55910' + p, { headers: { Authorization: 'Bearer ' + TOKEN } }));
    const b = await supApp.handle(new Request('http://127.0.0.1:55910' + p, { headers: { Authorization: 'Bearer ' + TOKEN } }));
    const [ta, tb] = [await a.text(), await b.text()];
    assert.equal(b.status, a.status, p); assert.equal(tb, ta, p);
    assert.doesNotMatch(tb, new RegExp(PRICE_MARKERS.join('|')), p);
  }
});

// ------------------------------------------------------------------ ADS2-I01: one revision or nothing
const gen = (n: string) => (t: Record<string, Record<string, unknown>[]>) => { for (const r of t['sku_details'] ?? []) r['product_name'] = n + '-' + String(r['sku_id']); };

test('I01 Codex case: count-preserving update between sku_details page 1 and 2 -> attempt discarded, result is ONE generation', async () => {
  const k = run({ between: (i, _u, _db, w) => { if (i === 1) w.write(gen('generation-2')); } });
  k.w.write(gen('generation-1'));                        // start: every row generation-1, revision 2
  const r = await src(k.f).loadShared(TOKEN);
  assert.ok(r.ok);
  const n = names(r);
  assert.equal(n.length, rows().sku_details.length);
  assert.ok(n.every(x => x.startsWith('generation-2')), 'no generation-1 row survives: ' + n.join(','));
  assert.equal(r.ok && r.revision, '3');
  assert.ok(k.log.some(e => e.answer === 'REVISION_CHANGED'), 'the DB refused the stale page');
});

test('I02 insert + delete that cancel out (same count) between pages -> restart; snapshot equals the post-write state', async () => {
  const k = run({ between: (i, _u, _db, w) => { if (i === 2) w.write(t => { const s = t['sku_details'] ?? []; s.splice(0, 1); s.push(sku({ sku_id: 'SKU9', sku: 'SYN-099', product_name: 'SYN New', series_id: null, series: null, inventory_condition: 'NEW' })); }); } });
  const r = await src(k.f).loadShared(TOKEN);
  assert.ok(r.ok);
  if (r.ok) { const ids = r.snapshot.sku_details.map(x => x['sku_id']); assert.ok(ids.includes('SKU9')); assert.equal(ids.length, rows().sku_details.length); assert.equal(r.revision, '2'); }
});

test('I03 Series rename committed between the sku_details and product_series reads -> restart; names come from one revision', async () => {
  let renamed = false;
  const k = run({ between: (_i, url, _db, w) => { if (!renamed && url.includes('km_product_series_page')) { renamed = true; w.write(t => { for (const s of t['product_series'] ?? []) if (s['series_id'] === 'SER1') s['series'] = 'SYN Series One Renamed'; for (const s of t['sku_details'] ?? []) if (s['series_id'] === 'SER1') s['series'] = 'SYN Series One Renamed'; }); } } });
  const r = await src(k.f).loadShared(TOKEN);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.snapshot.product_series.find(s => s['series_id'] === 'SER1')?.['series'], 'SYN Series One Renamed');
    assert.ok(r.snapshot.sku_details.filter(s => s['series_id'] === 'SER1').every(s => s['series'] === 'SYN Series One Renamed'), 'SKU text and mapping from the same revision');
  }
});

test('I04 product_features change committed mid-read -> restart; the features belong to the returned revision', async () => {
  let done = false;
  const k = run({ between: (_i, url, _db, w) => { if (!done && url.includes('km_product_features_page')) { done = true; w.write(t => { for (const f of t['product_features'] ?? []) if (f['feature_id'] === 'F1') f['product_title'] = 'SYN changed title'; }); } } });
  const r = await src(k.f).loadShared(TOKEN);
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.snapshot.product_features.find(f => f['feature_id'] === 'F1')?.['product_title'], 'SYN changed title'); assert.equal(r.revision, '2'); }
});

test('I05 a source that changes on every attempt -> SOURCE_CHANGING after exactly maxAttempts, nothing partial returned', async () => {
  let starts = 0;
  const k = run({ between: (_i, url, _db, w) => { if (!url.includes('p_revision')) starts++; else w.write(gen('g' + starts)); } });
  assert.deepEqual(await src(k.f, { maxAttempts: 3 }).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'SOURCE_CHANGING' });
  assert.equal(starts, 3, 'bounded: three attempts, no more');
});

test('I06 stable source: one attempt, no REVISION_CHANGED, revision returned unchanged', async () => {
  const k = run();
  const r = await src(k.f, { pageSize: 50 }).loadShared(TOKEN);
  assert.ok(r.ok); assert.equal(r.ok && r.revision, '1');
  assert.equal(k.log.length, 3, 'one page per table');
  assert.ok(!k.log.some(e => e.answer === 'REVISION_CHANGED'));
});

test('I07 empty tables at a valid revision = success with zero rows; NOT_READABLE = ACCESS_REVOKED; REVISION_MISSING refused — three different answers', async () => {
  const empty = fakeDb({});
  const r = await src(fakeRpc(empty).f).loadShared(TOKEN);
  assert.deepEqual(r, { ok: true, revision: '1', snapshot: { sku_details: [], product_series: [], product_features: [] } });
  const denied = fakeDb(data()); denied.readable = false;
  assert.deepEqual(await src(fakeRpc(denied).f).loadShared(TOKEN), { ok: false, kind: 'ACCESS_REVOKED' });
  assert.deepEqual(await src(fakeRpc(fakeDb(data(), null)).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'REVISION_MISSING' });
});

test('I08 the overall read budget covers all attempts: exhausted -> TIMEOUT, not a partial snapshot', async () => {
  let clock = 0;
  const k = run({ between: (_i, url, _db, w) => { clock += 40; if (url.includes('p_revision')) w.write(gen('x' + clock)); } });
  assert.deepEqual(await src(k.f, { timeoutMs: 100, readBudgetMs: 100, maxAttempts: 5, now: () => clock }).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'TIMEOUT' });
});

test('I09 a DB that answers another revision instead of refusing -> BAD_RESPONSE (the reader never trusts it)', async () => {
  const k = run({ otherRevision: true, between: (i, _u, _db, w) => { if (i === 1) w.write(gen('later')); } });
  assert.deepEqual(await src(k.f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'BAD_RESPONSE' });
});

test('I10 a total that changes between pages of one revision -> BAD_RESPONSE', async () => {
  assert.deepEqual(await src(run({ totalDrift: true }).f).loadShared(TOKEN), { ok: false, kind: 'UNAVAILABLE', reason: 'BAD_RESPONSE' });
});

test('I11 app: list cursor issued at one revision is CURSOR_STALE (409) at another; same revision continues; ACCESS_REVOKED is 403, never an empty list', async () => {
  const st = state();
  const rw = rows();
  const app = createApp({ principals: createMemoryPrincipalAdapter(st), skus: createMemorySkuSource(rw), capabilities: CAPS, allowedOrigins: [ORIGIN], logger: createLogger(() => {}), requestId: () => 'r', now: () => 0 });
  const get = async (p: string) => { const res = await app.handle(new Request('http://127.0.0.1:55910' + p, { headers: { Authorization: 'Bearer tA' } })); return { status: res.status, body: await res.json() as Record<string, unknown> }; };
  const p1 = await get('/api/sku-details?limit=2');
  assert.equal(p1.status, 200); assert.equal(p1.body['source_revision'], '1');
  const cur = (p1.body['page'] as { nextCursor: string }).nextCursor;
  const p2 = await get('/api/sku-details?limit=2&cursor=' + cur);
  assert.equal(p2.status, 200, 'same revision: next page');
  rw.revision = '2';
  const p3 = await get('/api/sku-details?limit=2&cursor=' + cur);
  assert.equal(p3.status, 409); assert.equal(p3.body['code'], 'CURSOR_STALE'); assert.equal(p3.body['source_revision'], '2'); assert.equal(p3.body['items'], undefined);
  rw.revoked = true;
  const p4 = await get('/api/sku-details');
  assert.equal(p4.status, 403); assert.equal(p4.body['code'], 'ACCESS_CHANGED'); assert.equal(p4.body['items'], undefined);
});

test('I12 every data answer of the slice carries source_revision (a client can pair a SKU with its Handbook)', async () => {
  const st = state();
  const rw = rows(); rw.revision = '42';
  const app = createApp({ principals: createMemoryPrincipalAdapter(st), skus: createMemorySkuSource(rw), capabilities: CAPS, allowedOrigins: [ORIGIN], logger: createLogger(() => {}), requestId: () => 'r', now: () => 0 });
  for (const p of ['/api/sku-details', '/api/sku-details/SKU1', '/api/sku-details/SKU_BAD', '/api/sku-details/NOPE', '/api/sku-details/SKU1/product-feature?language=en',
    '/api/product-features?series_id=SER1&language=fr', '/api/product-features/languages?series_id=SER1']) {
    const res = await app.handle(new Request('http://127.0.0.1:55910' + p, { headers: { Authorization: 'Bearer tA' } }));
    assert.equal((await res.json() as Record<string, unknown>)['source_revision'], '42', p);
  }
});

test('LIM01 documented dependency: a writer that BYPASSES the revision trigger is not detected (why 0005 must cover all writers; SQL T12)', async () => {
  const k = run({ between: (i, _u, _db, w) => { if (i === 1) w.writeNoBump(gen('bypass')); } });
  const r = await src(k.f).loadShared(TOKEN);
  assert.ok(r.ok, 'the reader cannot see a write that did not bump the revision');
  assert.ok(names(r).some(n => n.startsWith('bypass')) && names(r).some(n => !n.startsWith('bypass')), 'mixed — this is the limitation, not an accepted behaviour');
});
