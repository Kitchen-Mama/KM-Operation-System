// In-memory principal adapter for offline tests and the synthetic local demo. It mirrors km_my_access /
// km_redeem_invitation semantics (model/lifecycle-v3.cjs) over a mutable synthetic state; tokens are opaque test
// strings mapped to sessions. It is NOT an auth implementation and must never be wired to real users.
import type { AppStatus, PrincipalAdapter, RedeemResult, ResolveResult } from './principal.ts';

export interface MemoryUser { status: AppStatus; roles: string[]; siteIds: string[]; revision: number }
export interface MemoryState {
  sessions: Record<string, { userId: string; alive: boolean }>;          // token -> session
  users: Record<string, MemoryUser>;                                      // app users
  invitations: Record<string, { email: string; open: boolean }>;          // userId -> verified-email invitation (synthetic)
  outage?: 'TIMEOUT' | 'NETWORK' | 'UPSTREAM_5XX' | 'BAD_RESPONSE';
  calls: number;
}

export function createMemoryPrincipalAdapter(state: MemoryState): PrincipalAdapter {
  return {
    async resolve(token: string): Promise<ResolveResult> {
      state.calls++;
      if (state.outage) return { kind: 'unavailable', reason: state.outage };
      const s = state.sessions[token];
      if (!s) return { kind: 'unauthenticated', reason: 'TOKEN_REJECTED' };
      if (!s.alive) return { kind: 'unauthenticated', reason: 'SESSION_ENDED' };
      const u = state.users[s.userId];
      if (!u) return { kind: 'not_provisioned' };
      return { kind: 'principal', principal: { userId: s.userId, status: u.status, roles: [...u.roles].sort(),
        siteIds: u.status === 'ACTIVE' ? [...u.siteIds].sort() : [], revision: u.revision } };
    },
    async redeem(token: string): Promise<RedeemResult> {
      state.calls++;
      if (state.outage) return { kind: 'unavailable', reason: state.outage };
      const s = state.sessions[token];
      if (!s || !s.alive) return { kind: 'refused', code: 'AUTH_REQUIRED' };
      if (state.users[s.userId]) return { kind: 'refused', code: 'ALREADY_PROVISIONED' };
      const inv = state.invitations[s.userId];
      if (!inv) return { kind: 'refused', code: 'NOT_INVITED' };
      if (!inv.open) return { kind: 'refused', code: 'INVITATION_ALREADY_CLAIMED' };
      inv.open = false;
      state.users[s.userId] = { status: 'ACTIVE', roles: [], siteIds: [], revision: 1 };   // no role, no site
      return { kind: 'redeemed' };
    },
  };
}
