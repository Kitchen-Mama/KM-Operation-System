// Route-handler tests: real createApp() over Request/Response with memory adapters. No socket, no network.
// HANDLER layer only — not HTTP, not Google, not RLS. IDs H01-H22 keep SOURCE-1's intent (changes: TEST-DISPOSITION.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ORIGIN, PRICE_MARKERS, call, makeApp, rows, state } from './fixtures.ts';

const sameShape = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const strip = (x: Record<string, unknown>) => { const { request_id: _r, ...rest } = x; return JSON.stringify(rest); };
  return strip(a) === strip(b);
};
const ids = (b: Record<string, unknown>) => (b['items'] as Array<{ skuId: string }>).map(x => x.skuId);

test('H01 /api/me returns the principal from the adapter, never the token', async () => {
  const { app } = makeApp();
  const r = await call(app, 'GET', '/api/me', { token: 'tA' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body['site_ids'], ['S_KMA', 'S_KMW']);
  assert.equal(r.body['access_revision'], 3);
  assert.doesNotMatch(r.text, /tA/);
});

test('H02 missing / malformed Authorization -> 401 AUTH_REQUIRED / AUTH_MALFORMED', async () => {
  const { app } = makeApp();
  assert.equal((await call(app, 'GET', '/api/me')).body['code'], 'AUTH_REQUIRED');
  for (const a of ['tA', 'Basic dGVzdA==', 'Bearer', 'Bearer  tA', 'Bearer a b', 'bearer tA']) {
    const r = await call(app, 'GET', '/api/me', { auth: a });
    assert.equal(r.status, 401, a); assert.equal(r.body['code'], 'AUTH_MALFORMED', a);
  }
});

test('H03 token in the URL is refused before auth (access_token / token / km_access_token / apikey)', async () => {
  const { app, st } = makeApp();
  for (const k of ['access_token', 'token', 'km_access_token', 'apikey', 'refresh_token', 'Access_Token']) {
    const r = await call(app, 'GET', '/api/sku-details?' + k + '=tA', { token: 'tA' });
    assert.equal(r.status, 400, k); assert.equal(r.body['code'], 'TOKEN_IN_URL_REJECTED', k);
  }
  assert.equal(st.calls, 0, 'adapter never consulted');
});

test('H04 GET with a body -> 400 BODY_NOT_ALLOWED', async () => {
  const { app } = makeApp();
  assert.equal((await call(app, 'GET', '/api/sku-details', { token: 'tA', bodyOnGet: 12 })).body['code'], 'BODY_NOT_ALLOWED');
});

test('H05 writes: only POST /api/redeem exists; read routes 405; writer / admin / import / PM-edit paths 404', async () => {
  const { app } = makeApp();
  for (const p of ['/api/me', '/api/sites', '/api/sku-details', '/api/sku-details/SKU1', '/api/sku-details/SKU1/product-feature', '/api/product-features', '/api/product-features/languages']) {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) { const r = await call(app, m, p, { token: 'tPm' }); assert.equal(r.status, 405, m + ' ' + p); assert.equal(r.headers.get('allow'), 'GET, OPTIONS'); }
  }
  for (const m of ['GET', 'PUT', 'DELETE']) assert.equal((await call(app, m, '/api/redeem', { token: 'tNew' })).status, 405);
  for (const p of ['/api/admin/grant-site', '/api/km_admin_grant_site', '/api/snapshot/refresh', '/api/inventory', '/api/shipments', '/api/prices',
    '/api/sku-details/SKU1/edit', '/api/import', '/api/product-features/edit'])
    for (const tok of ['tPm', 'r_admin']) assert.equal((await call(app, 'POST', p, { token: tok })).status, 404, p);
  // /api/sku-details/import is the GET detail route for a sku_id spelled "import": POST answers 405 Allow GET, never a writer
  for (const tok of ['tPm', 'r_admin']) { const r = await call(app, 'POST', '/api/sku-details/import', { token: tok }); assert.equal(r.status, 405); assert.equal(r.headers.get('allow'), 'GET, OPTIONS'); }
});

test('H06 listing (Regional) routes are NOT registered: 404 for every caller, query, header and method', async () => {
  const { app } = makeApp();
  for (const p of ['/api/marketplace-skus', '/api/marketplace-skus/L1', '/api/marketplace-skus?slice=listings', '/api/marketplace-skus?enable=1&marketplace_id=S_KMA', '/api/regional'])
    for (const tok of ['tA', 'r_admin'])
      for (const h of [{}, { 'X-KM-Slice': 'listings' }, { 'X-KM-Feature': 'regional' }]) {
        const r = await call(app, 'GET', p, { token: tok, headers: h });
        assert.equal(r.status, 404, p); assert.equal(r.body['code'], 'ROUTE_NOT_FOUND', p);
      }
});

test('H07 Handbook by SKU: the SKU series_id + exact language; no series -> SERIES_NOT_ASSIGNED; quarantined SKU explicit', async () => {
  const { app } = makeApp();
  const en = await call(app, 'GET', '/api/sku-details/SKU1/product-feature?language=en', { token: 'tA' });
  assert.equal(en.body['code'], 'FOUND');
  const it = en.body['item'] as Record<string, unknown>;
  assert.equal(it['productTitle'], 'SYN english title'); assert.equal(it['productDescription'], 'SYN description');
  assert.deepEqual(it['bulletPoints'], [{ position: 1, text: 'SYN b1' }, { position: 3, text: 'SYN b3' }, { position: 7, text: 'SYN b7' }]);
  assert.equal(it['genericKeyword'], 'syn keyword');
  assert.equal((await call(app, 'GET', '/api/sku-details/SKU2/product-feature?language=en', { token: 'tA' })).body['code'], 'SERIES_NOT_ASSIGNED');
  assert.equal((await call(app, 'GET', '/api/sku-details/SKU_BAD/product-feature?language=en', { token: 'tA' })).body['code'], 'DATA_QUARANTINED');
  assert.equal((await call(app, 'GET', '/api/sku-details/NOPE/product-feature?language=en', { token: 'tA' })).status, 404);
  assert.equal((await call(app, 'GET', '/api/sku-details/SKU1/product-feature', { token: 'tA' })).body['code'], 'PARAM_REQUIRED');
});

test('H08 Handbook languages: present languages listed, ambiguous ones flagged, no content returned', async () => {
  const { app } = makeApp();
  const a = await call(app, 'GET', '/api/product-features/languages?series_id=SER1', { token: 'tA' });
  assert.deepEqual(a.body['languages'], [{ language: 'en', status: 'AVAILABLE' }, { language: 'zh-TW', status: 'AVAILABLE' }]);
  assert.doesNotMatch(a.text, /SYN english title/);
  const b = await call(app, 'GET', '/api/product-features/languages?series_id=SER2', { token: 'tA' });
  assert.deepEqual(b.body['languages'], [{ language: 'en', status: 'AMBIGUOUS' }]);
  assert.equal((await call(app, 'GET', '/api/product-features/languages?series_id=SER9', { token: 'tA' })).body['code'], 'SERIES_NOT_AVAILABLE');
});

test('H09 zero site grant: own sites empty, but SKU general content IS readable with a trusted role (policy change)', async () => {
  const { app } = makeApp();
  const s = await call(app, 'GET', '/api/sites', { token: 'tN' });
  assert.equal(s.status, 200); assert.equal(s.body['code'], 'OK_EMPTY'); assert.deepEqual(s.body['items'], []);
  assert.equal((await call(app, 'GET', '/api/sku-details', { token: 'tN' })).body['code'], 'LIST');
  assert.equal((await call(app, 'GET', '/api/product-features?series_id=SER1&language=en', { token: 'r_ceo' })).body['code'], 'FOUND');
});

test('H10 signed out (session ended) and suspended are refused on every protected route', async () => {
  const { app } = makeApp();
  for (const p of ['/api/me', '/api/sites', '/api/sku-details', '/api/sku-details/SKU1/product-feature?language=en']) {
    const e = await call(app, 'GET', p, { token: 'tEnded' }); assert.equal(e.status, 401, p); assert.equal(e.body['code'], 'SESSION_ENDED');
  }
  for (const p of ['/api/sites', '/api/sku-details', '/api/sku-details/SKU1', '/api/product-features?series_id=SER1&language=en', '/api/product-features/languages?series_id=SER1']) {
    const s = await call(app, 'GET', p, { token: 'tSus' }); assert.equal(s.status, 403, p); assert.equal(s.body['code'], 'USER_NOT_ACTIVE');
  }
  assert.deepEqual((await call(app, 'GET', '/api/me', { token: 'tSus' })).body['site_ids'], []);
  assert.equal((await call(app, 'GET', '/api/me', { token: 'unknown-token' })).body['code'], 'AUTH_REJECTED');
});

test('H11 role revoke applies on the next request; it is NOT a logout (session stays); logout ends it; no principal cache', async () => {
  const { app, st } = makeApp();
  assert.equal((await call(app, 'GET', '/api/sku-details', { token: 'tA' })).status, 200);
  const u = st.users['U_A']; assert.ok(u); u.roles = []; u.revision++;
  assert.equal((await call(app, 'GET', '/api/sku-details', { token: 'tA' })).body['code'], 'CAPABILITY_MISSING');
  const me = await call(app, 'GET', '/api/me', { token: 'tA' });
  assert.equal(me.status, 200, 'role revoke does not sign the user out'); assert.deepEqual(me.body['site_ids'], ['S_KMA', 'S_KMW'], 'other grants untouched');
  u.roles = ['operations_specialist'];
  assert.equal((await call(app, 'GET', '/api/sku-details', { token: 'tA' })).status, 200, 'reinstated role works on the next request');
  const sess = st.sessions['tA']; assert.ok(sess); sess.alive = false;
  assert.equal((await call(app, 'GET', '/api/me', { token: 'tA' })).body['code'], 'SESSION_ENDED');
  const before = st.calls; await call(app, 'GET', '/api/me', { token: 'tB' }); await call(app, 'GET', '/api/me', { token: 'tB' });
  assert.equal(st.calls - before, 2, 'one adapter call per request');
});

test('H12 empty capability map -> POLICY_UNDECIDED (no implicit read-all); no role / unknown role -> CAPABILITY_MISSING', async () => {
  const { app } = makeApp({ caps: {} });
  for (const p of ['/api/sku-details', '/api/sku-details/SKU1', '/api/sku-details/SKU1/product-feature?language=en', '/api/product-features?series_id=SER1&language=en', '/api/product-features/languages?series_id=SER1']) {
    const r = await call(app, 'GET', p, { token: 'tA' }); assert.equal(r.status, 403, p); assert.equal(r.body['code'], 'CAPABILITY_POLICY_UNDECIDED', p);
  }
  assert.equal((await call(app, 'GET', '/api/sites', { token: 'tA' })).status, 200, 'own site list needs no SKU capability');
  const d = makeApp().app;
  assert.equal((await call(d, 'GET', '/api/sku-details', { token: 'tNoRole' })).body['code'], 'CAPABILITY_MISSING');
  assert.equal((await call(d, 'GET', '/api/sku-details', { token: 'tUnk' })).body['code'], 'CAPABILITY_MISSING');
  const me = await call(d, 'GET', '/api/me', { token: 'tUnk' });
  assert.deepEqual(me.body['roles'], []); assert.equal(me.body['unknown_role_count'], 1);
});

test('H13 ids are decoded exactly once; malformed encoding is a structured 400', async () => {
  const { app } = makeApp();
  assert.equal((await call(app, 'GET', '/api/sku-details/SKU%2F7', { token: 'tA' })).status, 200);
  assert.equal((await call(app, 'GET', '/api/sku-details/SKU%252F7', { token: 'tA' })).status, 404);    // literal "SKU%2F7"
  const bad = await call(app, 'GET', '/api/sku-details/%E0%A4%A', { token: 'tA' });
  assert.equal(bad.status, 400); assert.equal(bad.body['code'], 'PATH_ENCODING_INVALID');
});

test('H14 parameters: duplicate, identity-bearing, unknown, required, over-long', async () => {
  const { app } = makeApp();
  assert.equal((await call(app, 'GET', '/api/sku-details?q=a&q=b', { token: 'tA' })).body['code'], 'PARAM_DUPLICATED');
  for (const k of ['company', 'user_id', 'role', 'site_ids', 'company_legal_entity_id'])
    assert.equal((await call(app, 'GET', '/api/sku-details?' + k + '=x', { token: 'tA' })).body['code'], 'IDENTITY_PARAM_REJECTED', k);
  assert.equal((await call(app, 'GET', '/api/sites?x=1', { token: 'tA' })).body['code'], 'PARAM_NOT_ALLOWED');
  assert.equal((await call(app, 'GET', '/api/product-features?series_id=SER1', { token: 'tA' })).body['code'], 'PARAM_REQUIRED');
  assert.equal((await call(app, 'GET', '/api/sku-details?q=' + 'x'.repeat(65), { token: 'tA' })).body['code'], 'PARAM_INVALID');
});

test('H15 product features: exact series_id + language, no fallback; ambiguous and unknown series explicit', async () => {
  const { app } = makeApp();
  const en = await call(app, 'GET', '/api/product-features?series_id=SER1&language=EN', { token: 'tA' });
  assert.equal(en.body['code'], 'FOUND'); assert.equal((en.body['item'] as { productTitle: string }).productTitle, 'SYN english title');
  const ja = await call(app, 'GET', '/api/product-features?series_id=SER1&language=ja', { token: 'tA' });
  assert.equal(ja.body['code'], 'FEATURE_NOT_SET'); assert.equal(ja.body['item'], null);
  assert.equal((await call(app, 'GET', '/api/product-features?series_id=SER1&language=zh', { token: 'tA' })).body['code'], 'FEATURE_NOT_SET', 'zh-TW is not served for zh');
  assert.equal((await call(app, 'GET', '/api/product-features?series_id=SER1&language=en-US', { token: 'tA' })).body['code'], 'FEATURE_NOT_SET', 'en is not served for en-US');
  assert.equal((await call(app, 'GET', '/api/product-features?series_id=SER2&language=en', { token: 'tA' })).body['code'], 'FEATURE_AMBIGUOUS');
  assert.equal((await call(app, 'GET', '/api/product-features?series_id=SER9&language=en', { token: 'tA' })).body['code'], 'SERIES_NOT_AVAILABLE');
  assert.equal((await call(app, 'GET', '/api/product-features?series_id=SER1&language=English', { token: 'tA' })).body['code'], 'LANGUAGE_INVALID');
});

test('H16 SKU master: quarantine is explicit, never defaulted to NEW', async () => {
  const { app } = makeApp();
  assert.deepEqual(ids((await call(app, 'GET', '/api/sku-details', { token: 'tA' })).body), ['SKU1', 'SKU2', 'SKU/7', 'SKU3', 'SKU4']);
  const bad = await call(app, 'GET', '/api/sku-details/SKU_BAD', { token: 'tA' });
  assert.equal(bad.status, 409); assert.deepEqual(bad.body['reasons'], ['CONDITION_UNKNOWN']);
  assert.deepEqual((await call(app, 'GET', '/api/sku-details/SKU_SER', { token: 'tA' })).body['reasons'], ['SERIES_REF_UNKNOWN']);
  assert.equal(((await call(app, 'GET', '/api/sku-details/SKU1', { token: 'tA' })).body['item'] as { inventoryCondition: string }).inventoryCondition, 'NEW');
});

test('H17 CORS: exact origin echoed, others refused, never "*"; preflight', async () => {
  const { app } = makeApp();
  const ok = await call(app, 'GET', '/api/me', { token: 'tA', origin: ORIGIN });
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  const bad = await call(app, 'GET', '/api/me', { token: 'tA', origin: 'http://evil.example' });
  assert.equal(bad.status, 403); assert.equal(bad.body['code'], 'ORIGIN_NOT_ALLOWED'); assert.equal(bad.headers.get('access-control-allow-origin'), null);
  const pre = await call(app, 'OPTIONS', '/api/redeem', { origin: ORIGIN });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal((await call(app, 'OPTIONS', '/api/me', { origin: 'null' })).status, 403);
  for (const r of [ok, pre]) assert.notEqual(r.headers.get('access-control-allow-origin'), '*');
});

test('H18 redeem: first activation grants nothing; repeat and uninvited refused; body token refused', async () => {
  const { app, st } = makeApp();
  const r = await call(app, 'POST', '/api/redeem', { token: 'tNew' });
  assert.equal(r.status, 200); assert.equal(r.body['code'], 'REDEEMED');
  const me = await call(app, 'GET', '/api/me', { token: 'tNew' });
  assert.deepEqual(me.body['roles'], []); assert.deepEqual(me.body['site_ids'], []);
  assert.equal((await call(app, 'GET', '/api/sku-details', { token: 'tNew' })).body['code'], 'CAPABILITY_MISSING', 'activation alone reads nothing');
  assert.equal((await call(app, 'POST', '/api/redeem', { token: 'tNew' })).status, 409);
  assert.equal((await call(app, 'POST', '/api/redeem', { token: 'tNoInv' })).body['code'], 'NOT_INVITED');
  assert.equal((await call(app, 'POST', '/api/redeem', { token: 'tEnded' })).status, 401);
  assert.equal((await call(app, 'POST', '/api/redeem', { body: '{"km_access_token":"tNoInv"}' })).body['code'], 'AUTH_REQUIRED', 'header is the only credential carrier');
  assert.equal((await call(app, 'POST', '/api/redeem', { token: 'tNoInv', body: '{"email":"review-person-4@example.invalid"}' })).body['code'], 'BODY_NOT_ALLOWED');
  assert.ok(st.users['U_NEW']);
});

test('H19 not provisioned: /api/me says so (to offer redeem); data routes refuse', async () => {
  const { app } = makeApp();
  const me = await call(app, 'GET', '/api/me', { token: 'tNoInv' });
  assert.equal(me.status, 200); assert.equal(me.body['state'], 'NOT_PROVISIONED');
  assert.equal((await call(app, 'GET', '/api/sku-details', { token: 'tNoInv' })).status, 403);
});

test('H20 auth service failure is 503 AUTH_UNAVAILABLE (with reason), never a deny code, never a fallback', async () => {
  for (const o of ['TIMEOUT', 'NETWORK', 'UPSTREAM_5XX', 'BAD_RESPONSE'] as const) {
    const st = state(); st.outage = o;
    const r = await call(makeApp({ st }).app, 'GET', '/api/sku-details', { token: 'tA' });
    assert.equal(r.status, 503, o); assert.equal(r.body['code'], 'AUTH_UNAVAILABLE'); assert.equal(r.body['reason'], o);
  }
});

test('H21 data source failure is 503 DATA_UNAVAILABLE / SNAPSHOT_SOURCE_MISSING, distinct from auth failure', async () => {
  const rw = rows(); rw.down = true;
  const r = await call(makeApp({ rw }).app, 'GET', '/api/sku-details', { token: 'tA' });
  assert.equal(r.status, 503); assert.equal(r.body['code'], 'DATA_UNAVAILABLE');
  const rm = rows(); rm.missing = ['product_series'];
  const m = await call(makeApp({ rw: rm }).app, 'GET', '/api/sku-details', { token: 'tA' });
  assert.equal(m.body['code'], 'SNAPSHOT_SOURCE_MISSING'); assert.deepEqual(m.body['missing'], ['product_series']);
});

test('H22 access log: route pattern + status + code only; no token, no query string, no id', async () => {
  const { app, logs } = makeApp();
  await call(app, 'GET', '/api/sku-details/SKU4', { token: 'tA' });
  await call(app, 'GET', '/api/me?access_token=SECRET_IN_URL', { token: 'tA' });
  const all = logs.join('\n');
  assert.doesNotMatch(all, /tA|SECRET_IN_URL|SKU4|Bearer/);
  assert.match(all, /GET \/api\/sku-details\/:id/);
});

// ------------------------------------------------------------------ new in SOURCE-2
test('H23 sensitive field groups never appear: no price column name or synthetic price value for ANY role, incl. admin', async () => {
  const { app } = makeApp();
  for (const tok of ['tA', 'tPm', 'r_admin', 'r_cfo', 'r_finance', 'r_ceo']) {
    for (const p of ['/api/sku-details', '/api/sku-details/SKU1', '/api/sku-details/SKU1/product-feature?language=en', '/api/product-features?series_id=SER1&language=en']) {
      const r = await call(app, 'GET', p, { token: tok });
      assert.equal(r.status, 200, tok + ' ' + p);
      for (const m of PRICE_MARKERS) assert.ok(!r.text.includes(m), tok + ' ' + p + ' leaked ' + m);
      assert.doesNotMatch(r.text, /minimum_?price|msrp|selling_?price|base_?currency|basePrice|referral/i, tok + ' ' + p);
    }
  }
});

test('H24 paging: bounded limit, stable order, opaque cursor bound to the query, diagnostics on the first page only', async () => {
  const { app } = makeApp();
  const p1 = await call(app, 'GET', '/api/sku-details?limit=2', { token: 'tA' });
  assert.deepEqual(ids(p1.body), ['SKU1', 'SKU2']);
  const page = p1.body['page'] as { nextCursor: string; limit: number }; assert.equal(page.limit, 2); assert.ok(page.nextCursor);
  assert.ok(Array.isArray(p1.body['quarantined']));
  const p2 = await call(app, 'GET', '/api/sku-details?limit=2&cursor=' + page.nextCursor, { token: 'tA' });
  assert.deepEqual(ids(p2.body), ['SKU/7', 'SKU3']); assert.equal(p2.body['quarantined'], null);
  const p3 = await call(app, 'GET', '/api/sku-details?limit=2&cursor=' + (p2.body['page'] as { nextCursor: string }).nextCursor, { token: 'tA' });
  assert.deepEqual(ids(p3.body), ['SKU4']); assert.equal((p3.body['page'] as { nextCursor: unknown }).nextCursor, null);
  assert.equal((await call(app, 'GET', '/api/sku-details?limit=2&q=pan&cursor=' + page.nextCursor, { token: 'tA' })).body['code'], 'CURSOR_MISMATCH');
  assert.equal((await call(app, 'GET', '/api/sku-details?cursor=not-a-cursor!', { token: 'tA' })).body['code'], 'CURSOR_INVALID');
  for (const l of ['0', '101', '-1', '2.5', 'abc']) assert.equal((await call(app, 'GET', '/api/sku-details?limit=' + l, { token: 'tA' })).body['code'], 'PARAM_INVALID', l);
  assert.equal((await call(app, 'GET', '/api/sku-details?sort=updated_at', { token: 'tA' })).body['code'], 'SORT_NOT_SUPPORTED');
  assert.deepEqual(ids((await call(app, 'GET', '/api/sku-details?sort=product_name', { token: 'tA' })).body), ['SKU3', 'SKU1', 'SKU4', 'SKU2', 'SKU/7']);
});

test('H25 search and filters run on the integrity-checked rows; invalid filter values refused', async () => {
  const { app } = makeApp();
  assert.deepEqual(ids((await call(app, 'GET', '/api/sku-details?q=pan', { token: 'tA' })).body), ['SKU1', 'SKU4']);
  assert.deepEqual(ids((await call(app, 'GET', '/api/sku-details?q=SYN-003', { token: 'tA' })).body), [], 'quarantined SKU never matches a search');
  assert.deepEqual(ids((await call(app, 'GET', '/api/sku-details?category=tools', { token: 'tA' })).body), ['SKU/7']);
  assert.deepEqual(ids((await call(app, 'GET', '/api/sku-details?lifecycle=EOL', { token: 'tA' })).body), ['SKU2']);
  assert.deepEqual(ids((await call(app, 'GET', '/api/sku-details?inventory_condition=LIKE_NEW', { token: 'tA' })).body), ['SKU2', 'SKU4']);
  assert.equal((await call(app, 'GET', '/api/sku-details?inventory_condition=new', { token: 'tA' })).body['code'], 'PARAM_INVALID');
});

test('H26 Series name authority = sku_details.series; product_series never overrides; same-id disagreement -> CONFLICT', async () => {
  const { app } = makeApp();
  const s1 = (await call(app, 'GET', '/api/sku-details/SKU1', { token: 'tA' })).body['item'] as { series: Record<string, unknown> };
  assert.deepEqual(s1.series, { seriesId: 'SER1', name: 'SYN Series One', nameSource: 'sku_details', mapping: 'MATCH' });
  const s3 = (await call(app, 'GET', '/api/sku-details/SKU3', { token: 'tA' })).body['item'] as { series: Record<string, unknown> };
  assert.deepEqual(s3.series, { seriesId: 'SER3', name: 'SYN Series Three X', nameSource: 'sku_details', mapping: 'CONFLICT' }, 'own text kept, registry text not used');
  const f3 = (await call(app, 'GET', '/api/product-features?series_id=SER3&language=en', { token: 'tA' })).body['item'] as { series: Record<string, unknown> };
  assert.deepEqual(f3.series, { seriesId: 'SER3', name: null, nameSource: 'none', mapping: 'CONFLICT' }, 'no name chosen for a conflicting series');
  const f1 = (await call(app, 'GET', '/api/product-features?series_id=SER1&language=en', { token: 'tA' })).body['item'] as { series: Record<string, unknown> };
  assert.equal(f1.series['name'], 'SYN Series One');
});
