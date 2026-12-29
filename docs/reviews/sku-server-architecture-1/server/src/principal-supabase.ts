// Supabase RPC principal adapter. Calls the two DB functions of 0002 v3 with the USER's own token:
//   POST {supabaseUrl}/rest/v1/rpc/km_my_access        -> session alive + app status + roles + sites (per request)
//   POST {supabaseUrl}/rest/v1/rpc/km_redeem_invitation -> first activation
// JWT signature / expiry are checked by Supabase (PostgREST) — this file does no cryptography. Session revocation is
// checked INSIDE the DB function (auth.sessions), which signature checks alone cannot do.
// fetch is injected so tests run with a fake upstream and import never touches the network.
import type { PrincipalAdapter, Principal, RedeemCode, RedeemResult, ResolveResult } from './principal.ts';
import { REDEEM_CODES } from './principal.ts';

export type FetchLike = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<Response>;

export interface SupabaseAdapterOptions {
  readonly supabaseUrl: string;      // origin only, validated by loadConfig
  readonly anonKey: string;
  readonly timeoutMs: number;
  readonly fetch: FetchLike;
}

type Upstream = { kind: 'json'; status: number; body: unknown } | { kind: 'fail'; reason: 'TIMEOUT' | 'NETWORK' | 'BAD_RESPONSE' | 'UPSTREAM_5XX' | 'UPSTREAM_UNEXPECTED' }
  | { kind: 'status'; status: 401 | 403 };

const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');

export function createSupabasePrincipalAdapter(o: SupabaseAdapterOptions): PrincipalAdapter {
  async function rpc(fn: 'km_my_access' | 'km_redeem_invitation', token: string): Promise<Upstream> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs);
    let res: Response;
    try {
      res = await o.fetch(o.supabaseUrl + '/rest/v1/rpc/' + fn, {
        method: 'POST',
        headers: { apikey: o.anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: '{}',
        signal: ctl.signal,
      });
    } catch {
      clearTimeout(timer);
      return { kind: 'fail', reason: ctl.signal.aborted ? 'TIMEOUT' : 'NETWORK' };   // no upstream text is kept
    }
    try {
      if (res.status === 401) return { kind: 'status', status: 401 };
      if (res.status === 403) return { kind: 'status', status: 403 };
      if (res.status >= 500) return { kind: 'fail', reason: 'UPSTREAM_5XX' };
      if (res.status !== 200) return { kind: 'fail', reason: 'UPSTREAM_UNEXPECTED' };
      const text = await res.text();
      try { return { kind: 'json', status: 200, body: JSON.parse(text) as unknown }; } catch { return { kind: 'fail', reason: 'BAD_RESPONSE' }; }
    } catch {
      return { kind: 'fail', reason: ctl.signal.aborted ? 'TIMEOUT' : 'NETWORK' };
    } finally { clearTimeout(timer); }
  }

  return {
    async resolve(token: string): Promise<ResolveResult> {
      const u = await rpc('km_my_access', token);
      if (u.kind === 'fail') return { kind: 'unavailable', reason: u.reason };
      if (u.kind === 'status') return u.status === 401 ? { kind: 'unauthenticated', reason: 'TOKEN_REJECTED' } : { kind: 'forbidden', reason: 'UPSTREAM_FORBIDDEN' };
      const b = u.body as Record<string, unknown> | null;
      if (!b || typeof b !== 'object' || Array.isArray(b)) return { kind: 'unavailable', reason: 'BAD_RESPONSE' };
      switch (b['state']) {
        case 'NO_SESSION': return { kind: 'unauthenticated', reason: 'NO_SESSION' };
        case 'SESSION_ENDED': return { kind: 'unauthenticated', reason: 'SESSION_ENDED' };
        case 'NOT_PROVISIONED': return { kind: 'not_provisioned' };
        case 'OK': {
          const st = b['status'];
          if (typeof b['user_id'] !== 'string' || (st !== 'ACTIVE' && st !== 'SUSPENDED' && st !== 'INVITED') || !isStrArr(b['roles']) || !isStrArr(b['site_ids'])
            || typeof b['access_revision'] !== 'number') return { kind: 'unavailable', reason: 'BAD_RESPONSE' };
          const p: Principal = Object.freeze({ userId: b['user_id'], status: st, roles: Object.freeze([...b['roles']]),
            siteIds: Object.freeze(st === 'ACTIVE' ? [...b['site_ids']] : []), revision: b['access_revision'] });
          return { kind: 'principal', principal: p };
        }
        default: return { kind: 'unavailable', reason: 'BAD_RESPONSE' };    // unknown state is not a decision
      }
    },
    async redeem(token: string): Promise<RedeemResult> {
      const u = await rpc('km_redeem_invitation', token);
      if (u.kind === 'fail') return { kind: 'unavailable', reason: u.reason };
      if (u.kind === 'status') return u.status === 401 ? { kind: 'unauthenticated', reason: 'TOKEN_REJECTED' } : { kind: 'forbidden', reason: 'UPSTREAM_FORBIDDEN' };
      const b = u.body as Record<string, unknown> | null;
      if (!b || typeof b !== 'object' || Array.isArray(b)) return { kind: 'unavailable', reason: 'BAD_RESPONSE' };
      if (b['ok'] === true) return { kind: 'redeemed' };
      const code = b['code'];
      if (b['ok'] === false && typeof code === 'string' && (REDEEM_CODES as readonly string[]).includes(code)) return { kind: 'refused', code: code as RedeemCode };
      return { kind: 'unavailable', reason: 'BAD_RESPONSE' };
    },
  };
}
