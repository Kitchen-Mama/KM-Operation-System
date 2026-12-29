// Config validation and secret masking. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.ts';
import { createLogger, redact } from '../src/redact.ts';
import { createApp } from '../src/app.ts';
import { createSupabasePrincipalAdapter } from '../src/principal-supabase.ts';
import { createMemorySkuSource } from '../src/sku-source-memory.ts';
import { CAPS, ORIGIN, rows } from './fixtures.ts';

const GOOD = { KM_DEV_SUPABASE_URL: 'https://synref0001.supabase.co', KM_DEV_SUPABASE_ANON_KEY: 'syn-anon-public', KM_DEV_ALLOWED_ORIGINS: ORIGIN };

test('C01 valid Dev config loads; defaults only for port range and timeout', () => {
  const r = loadConfig(GOOD);
  assert.ok(r.ok);
  if (r.ok) { assert.deepEqual(r.config.portRange, [55910, 55919]); assert.equal(r.config.host, '127.0.0.1'); }
});

test('C02 missing values are errors, never a fake success', () => {
  const r = loadConfig({});
  assert.ok(!r.ok);
  if (!r.ok) assert.ok(r.errors.length >= 3);
});

test('C03 refuses http, non-supabase host, paths, wildcard / non-local origins, out-of-range ports, service-role key', () => {
  const bad: Array<Record<string, string>> = [
    { ...GOOD, KM_DEV_SUPABASE_URL: 'http://synref0001.supabase.co' },
    { ...GOOD, KM_DEV_SUPABASE_URL: 'https://evil.example.com' },
    { ...GOOD, KM_DEV_SUPABASE_URL: 'https://synref0001.supabase.co/rest/v1' },
    { ...GOOD, KM_DEV_ALLOWED_ORIGINS: '*' },
    { ...GOOD, KM_DEV_ALLOWED_ORIGINS: 'https://example.com' },
    { ...GOOD, KM_DEV_PORT_RANGE: '8080-8081' },
    { ...GOOD, SUPABASE_SERVICE_ROLE_KEY: 'x' },
  ];
  for (const e of bad) assert.ok(!loadConfig(e).ok, JSON.stringify(Object.keys(e)));
});

test('S01 redact() masks Bearer values, JWT-shaped strings and token fields', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTWU4ifQ.c2lnbmF0dXJlLXN5bg';
  const t = redact('Authorization: Bearer abc.def ' + jwt + ' {"refresh_token":"r-123","km_access_token":"k-9"} access_token=zz');
  assert.doesNotMatch(t, /abc\.def|eyJ|r-123|k-9|zz/);
});

test('S02 no response body, header or log line carries the token, even when the upstream echoes it', async () => {
  const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTRUNSRVQifQ.c2VjcmV0LXNpZw';
  const logs: string[] = [];
  const echo = async () => new Response('{"message":"bad token ' + TOKEN + '"}', { status: 500 });
  const app = createApp({
    principals: createSupabasePrincipalAdapter({ supabaseUrl: 'https://synref0001.supabase.co', anonKey: 'syn-anon-public', timeoutMs: 100, fetch: echo }),
    skus: createMemorySkuSource(rows()), capabilities: CAPS, allowedOrigins: [ORIGIN], logger: createLogger(l => logs.push(l)),
  });
  const res = await app.handle(new Request('http://127.0.0.1:55910/api/me', { headers: { Authorization: 'Bearer ' + TOKEN } }));
  const text = await res.text();
  const hdrs: string[] = []; res.headers.forEach((v, k) => hdrs.push(k + ':' + v));
  assert.equal(res.status, 503);
  for (const s of [text, hdrs.join('\n'), logs.join('\n')]) { assert.doesNotMatch(s, /eyJ/); assert.doesNotMatch(s, /c2VjcmV0/); }
});

test('C04 source paging bounds: defaults 500 / 20000; out-of-range values are errors', () => {
  const r = loadConfig(GOOD);
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.config.sourcePageSize, 500); assert.equal(r.config.sourceMaxRows, 20000); }
  for (const e of [{ KM_DEV_SOURCE_PAGE_SIZE: '10' }, { KM_DEV_SOURCE_PAGE_SIZE: '5000' }, { KM_DEV_SOURCE_MAX_ROWS: '0' }, { KM_DEV_SOURCE_MAX_ROWS: 'abc' }])
    assert.ok(!loadConfig({ ...GOOD, ...e }).ok, JSON.stringify(e));
  const ok = loadConfig({ ...GOOD, KM_DEV_SOURCE_PAGE_SIZE: '100', KM_DEV_SOURCE_MAX_ROWS: '300' });
  assert.ok(ok.ok); if (ok.ok) { assert.equal(ok.config.sourcePageSize, 100); assert.equal(ok.config.sourceMaxRows, 300); }
});
