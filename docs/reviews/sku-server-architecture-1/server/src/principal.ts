// Principal adapter contract. The ONLY source of who the caller is and which sites they may see.
// Semantics shared with GS (which carries the token in its POST envelope as km_access_token): one km_my_access()
// call per request, no cache. Node carries the token in the Authorization header.
// Results keep "the caller is not allowed" apart from "we could not find out" — the latter is never a deny code that
// looks like an auth decision, and never falls back to the shared password.

export type AppStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED';

export interface Principal {
  readonly userId: string;
  readonly status: AppStatus;
  readonly roles: readonly string[];
  readonly siteIds: readonly string[];      // empty unless status ACTIVE (km_my_access rule)
  readonly revision: number;
}

export type ResolveResult =
  | { kind: 'principal'; principal: Principal }
  | { kind: 'not_provisioned' }                                                   // signed in, no app user yet (may redeem)
  | { kind: 'unauthenticated'; reason: 'NO_SESSION' | 'SESSION_ENDED' | 'TOKEN_REJECTED' }   // 401
  | { kind: 'forbidden'; reason: 'UPSTREAM_FORBIDDEN' }                           // 403 from the DB (e.g. EXECUTE not granted)
  | { kind: 'unavailable'; reason: 'TIMEOUT' | 'NETWORK' | 'UPSTREAM_5XX' | 'BAD_RESPONSE' | 'UPSTREAM_UNEXPECTED' };  // 503

export type RedeemCode = 'AUTH_REQUIRED' | 'ALREADY_PROVISIONED' | 'EMAIL_NOT_VERIFIED' | 'NOT_INVITED' | 'INVITATION_EXPIRED'
  | 'INVITATION_REVOKED' | 'INVITATION_ALREADY_CLAIMED';
export const REDEEM_CODES: readonly RedeemCode[] = ['AUTH_REQUIRED', 'ALREADY_PROVISIONED', 'EMAIL_NOT_VERIFIED', 'NOT_INVITED',
  'INVITATION_EXPIRED', 'INVITATION_REVOKED', 'INVITATION_ALREADY_CLAIMED'];

export type RedeemResult =
  | { kind: 'redeemed' }
  | { kind: 'refused'; code: RedeemCode }
  | { kind: 'unauthenticated'; reason: 'TOKEN_REJECTED' }
  | { kind: 'forbidden'; reason: 'UPSTREAM_FORBIDDEN' }
  | { kind: 'unavailable'; reason: 'TIMEOUT' | 'NETWORK' | 'UPSTREAM_5XX' | 'BAD_RESPONSE' | 'UPSTREAM_UNEXPECTED' };

export interface PrincipalAdapter {
  resolve(accessToken: string): Promise<ResolveResult>;
  redeem(accessToken: string): Promise<RedeemResult>;
}
