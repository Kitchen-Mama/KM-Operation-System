// Supabase RPC adapter against a FAKE upstream (injected fetch). No network. Covers the upstream error mapping:
// timeout / non-JSON / 401 / 403 / 5xx / disconnect, and that "not allowed" and "service down" stay distinct.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabasePrincipalAdapter } from '../src/principal-supabase.ts';
import type { FetchLike } from '../src/principal-supabase.ts';

const URL0 = 'https://synref0001.supabase.co';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTWU4ifQ.c2lnbmF0dXJlLXN5bg';
type Seen = { url: string; headers: Record<string, string>; body: string };
function fake(respond: (seen: Seen) => Promise<Response> | Response, seen: Seen[] = []): FetchLike {
  return async (url, init) => { const s = { url, headers: init.headers, body: init.body }; seen.push(s); return respond(s); };
}
const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
const mk = (f: FetchLike, timeoutMs = 200) => createSupabasePrincipalAdapter({ supabaseUrl: URL0, anonKey: 'syn-anon-public', timeoutMs, fetch: f });

test('P01 calls ONLY the configured RPC path, token in Authorization header, never in the URL or body', async () => {
  const seen: Seen[] = [];
  await mk(fake(() => json(200, { state: 'NO_SESSION' }), seen)).resolve(TOKEN);
  const s = seen[0]; assert.ok(s);
  assert.equal(s.url, URL0 + '/rest/v1/rpc/km_my_access');
  assert.equal(s.headers['Authorization'], 'Bearer ' + TOKEN);
  assert.equal(s.headers['apikey'], 'syn-anon-public');
  assert.equal(s.body, '{}');
  assert.doesNotMatch(s.url, /eyJ/);
});

test('P02 OK shape -> principal; suspended -> no sites', async () => {
  const a = await mk(fake(() => json(200, { state: 'OK', user_id: 'U1', status: 'ACTIVE', roles: ['pm'], site_ids: ['S1'], access_revision: 4 }))).resolve(TOKEN);
  assert.equal(a.kind, 'principal');
  if (a.kind === 'principal') { assert.deepEqual(a.principal.siteIds, ['S1']); assert.equal(a.principal.revision, 4); }
  const s = await mk(fake(() => json(200, { state: 'OK', user_id: 'U1', status: 'SUSPENDED', roles: ['pm'], site_ids: ['S1'], access_revision: 5 }))).resolve(TOKEN);
  assert.ok(s.kind === 'principal' && s.principal.siteIds.length === 0);
});

test('P03 NO_SESSION / SESSION_ENDED / NOT_PROVISIONED map to their own kinds', async () => {
  assert.deepEqual(await mk(fake(() => json(200, { state: 'NO_SESSION' }))).resolve(TOKEN), { kind: 'unauthenticated', reason: 'NO_SESSION' });
  assert.deepEqual(await mk(fake(() => json(200, { state: 'SESSION_ENDED' }))).resolve(TOKEN), { kind: 'unauthenticated', reason: 'SESSION_ENDED' });
  assert.deepEqual(await mk(fake(() => json(200, { state: 'NOT_PROVISIONED' }))).resolve(TOKEN), { kind: 'not_provisioned' });
});

test('P04 401 -> unauthenticated TOKEN_REJECTED; 403 -> forbidden (both are decisions, not outages)', async () => {
  assert.deepEqual(await mk(fake(() => json(401, { message: 'JWT expired' }))).resolve(TOKEN), { kind: 'unauthenticated', reason: 'TOKEN_REJECTED' });
  assert.deepEqual(await mk(fake(() => json(403, { message: 'permission denied' }))).resolve(TOKEN), { kind: 'forbidden', reason: 'UPSTREAM_FORBIDDEN' });
});

test('P05 5xx / other status / non-JSON / unknown state / bad shape -> unavailable (not a deny)', async () => {
  for (const st of [500, 502, 503, 504]) assert.deepEqual(await mk(fake(() => json(st, {}))).resolve(TOKEN), { kind: 'unavailable', reason: 'UPSTREAM_5XX' });
  assert.deepEqual(await mk(fake(() => json(404, {}))).resolve(TOKEN), { kind: 'unavailable', reason: 'UPSTREAM_UNEXPECTED' });
  assert.deepEqual(await mk(fake(() => new Response('<html>gateway</html>', { status: 200 }))).resolve(TOKEN), { kind: 'unavailable', reason: 'BAD_RESPONSE' });
  assert.deepEqual(await mk(fake(() => json(200, { state: 'MAYBE' }))).resolve(TOKEN), { kind: 'unavailable', reason: 'BAD_RESPONSE' });
  assert.deepEqual(await mk(fake(() => json(200, { state: 'OK', user_id: 'U1', status: 'ACTIVE', roles: 'pm', site_ids: [], access_revision: 1 }))).resolve(TOKEN), { kind: 'unavailable', reason: 'BAD_RESPONSE' });
  assert.deepEqual(await mk(fake(() => json(200, [1, 2]))).resolve(TOKEN), { kind: 'unavailable', reason: 'BAD_RESPONSE' });
});

test('P06 timeout -> TIMEOUT; connection error -> NETWORK', async () => {
  const hang: FetchLike = (_u, init) => new Promise((_res, rej) => { init.signal.addEventListener('abort', () => rej(new Error('aborted'))); });
  assert.deepEqual(await mk(hang, 30).resolve(TOKEN), { kind: 'unavailable', reason: 'TIMEOUT' });
  const down: FetchLike = async () => { throw new TypeError('fetch failed: ECONNREFUSED ' + TOKEN); };
  const r = await mk(down).resolve(TOKEN);
  assert.deepEqual(r, { kind: 'unavailable', reason: 'NETWORK' });
  assert.doesNotMatch(JSON.stringify(r), /eyJ|ECONNREFUSED/);
});

test('P07 redeem: ok / each refusal code / unknown code -> unavailable', async () => {
  assert.deepEqual(await mk(fake(() => json(200, { ok: true }))).redeem(TOKEN), { kind: 'redeemed' });
  for (const c of ['NOT_INVITED', 'INVITATION_EXPIRED', 'INVITATION_REVOKED', 'INVITATION_ALREADY_CLAIMED', 'EMAIL_NOT_VERIFIED', 'ALREADY_PROVISIONED', 'AUTH_REQUIRED'])
    assert.deepEqual(await mk(fake(() => json(200, { ok: false, code: c }))).redeem(TOKEN), { kind: 'refused', code: c });
  assert.deepEqual(await mk(fake(() => json(200, { ok: false, code: 'SOMETHING_NEW' }))).redeem(TOKEN), { kind: 'unavailable', reason: 'BAD_RESPONSE' });
  const seen: Seen[] = []; await mk(fake(() => json(200, { ok: true }), seen)).redeem(TOKEN);
  assert.equal(seen[0]?.url, URL0 + '/rest/v1/rpc/km_redeem_invitation');
});
