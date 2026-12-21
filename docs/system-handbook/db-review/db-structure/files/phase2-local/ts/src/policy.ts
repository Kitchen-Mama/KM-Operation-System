// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// SYNTHETIC actor + policy adapter for deny / allow tests.
//
// *** SYNTHETIC_NOT_FORMAL_AUTHORIZATION ***
// This is NOT the Owner's RBAC, NOT a role pack, NOT a decision about who may do what. It exists only so the job's
// deny / allow wiring can be tested with synthetic actors (ids prefixed SYN-). Formal roles / permissions are an
// Owner decision still open; nothing here pre-empts it. Default is DENY for everything not explicitly granted,
// unauthenticated actors are always denied, and there is no wildcard / allow-all rule (refused at construction).
import type { Actor, PolicyAction, PolicyAdapter, PolicyDecision, PolicyResource } from './adapters.ts';

export const SYNTHETIC_AUTHORITY = 'SYNTHETIC_NOT_FORMAL_AUTHORIZATION' as const;
const ACTIONS: ReadonlyArray<PolicyAction> = ['PO_DOCUMENT_GENERATE', 'PO_DOCUMENT_QUERY', 'PO_DOCUMENT_REGENERATE'];
const SYN_ID_RE = /^SYN-[A-Za-z0-9._-]{1,64}$/;

/** One explicit synthetic grant: actor x action (x optional PO id list). No wildcards. */
export interface SyntheticGrant {
  readonly rule_id: string;
  readonly actor_id: string;
  readonly action: PolicyAction;
  /** when present, only these purchase_order_id values (compared as String) */
  readonly purchase_order_ids?: ReadonlyArray<string>;
}

/**
 * Build a synthetic actor (runtime-validated: id must be SYN-...). `authenticated` simulates what a trusted identity
 * adapter would say; it is never taken from a request body. Test: test/policy.test.ts.
 */
export function syntheticActor(actorId: string, authenticated: boolean): Actor {
  if (typeof actorId !== 'string' || !SYN_ID_RE.test(actorId)) throw new Error('POLICY_ACTOR_INVALID: synthetic actor ids must match SYN-*');
  if (typeof authenticated !== 'boolean') throw new Error('POLICY_ACTOR_INVALID: authenticated must be boolean');
  return Object.freeze({ actor_id: actorId, authenticated, synthetic: true });
}

function deny(reason: string): PolicyDecision { return Object.freeze({ effect: 'DENY', reason }); }

/**
 * In-memory SYNTHETIC policy (default deny). Grants are validated and frozen at construction; '*' or empty ids are
 * refused (no allow-all). decide() validates its inputs at runtime and denies anything malformed.
 * Test: test/policy.test.ts, test/job.test.ts "policy: deny before any adapter call".
 */
export function createSyntheticPolicy(grants: ReadonlyArray<SyntheticGrant>): PolicyAdapter & { readonly authority: typeof SYNTHETIC_AUTHORITY; readonly decisions: ReadonlyArray<PolicyDecision> } {
  if (!Array.isArray(grants)) throw new Error('POLICY_GRANTS_INVALID');
  const frozen: SyntheticGrant[] = grants.map((g, i) => {
    if (!g || typeof g !== 'object') throw new Error('POLICY_GRANT_INVALID: #' + i);
    if (typeof g.rule_id !== 'string' || !g.rule_id) throw new Error('POLICY_GRANT_INVALID: rule_id #' + i);
    if (typeof g.actor_id !== 'string' || !SYN_ID_RE.test(g.actor_id)) throw new Error('POLICY_GRANT_INVALID: actor_id must be an explicit SYN-* id (no wildcard) #' + i);
    if (ACTIONS.indexOf(g.action) < 0) throw new Error('POLICY_GRANT_INVALID: action #' + i);
    if (g.purchase_order_ids !== undefined) {
      if (!Array.isArray(g.purchase_order_ids) || !g.purchase_order_ids.length || (g.purchase_order_ids as ReadonlyArray<unknown>).some((p: unknown) => typeof p !== 'string' || !p || p === '*')) {
        throw new Error('POLICY_GRANT_INVALID: purchase_order_ids must be explicit non-empty ids #' + i);
      }
      return Object.freeze({ rule_id: g.rule_id, actor_id: g.actor_id, action: g.action, purchase_order_ids: Object.freeze(g.purchase_order_ids.slice()) });
    }
    return Object.freeze({ rule_id: g.rule_id, actor_id: g.actor_id, action: g.action });
  });
  const decisions: PolicyDecision[] = [];
  const record = (d: PolicyDecision): PolicyDecision => { decisions.push(d); return d; };
  return Object.freeze({
    authority: SYNTHETIC_AUTHORITY,
    decisions,
    decide(actor: Actor | null | undefined, action: PolicyAction, resource: PolicyResource): PolicyDecision {
      if (!actor || typeof actor !== 'object') return record(deny('POLICY_NO_ACTOR'));
      if (actor.authenticated !== true) return record(deny('POLICY_UNAUTHENTICATED'));
      if (typeof actor.actor_id !== 'string' || !SYN_ID_RE.test(actor.actor_id)) return record(deny('POLICY_ACTOR_NOT_SYNTHETIC'));
      if (ACTIONS.indexOf(action) < 0) return record(deny('POLICY_ACTION_UNKNOWN'));
      if (!resource || typeof resource !== 'object') return record(deny('POLICY_RESOURCE_INVALID'));
      const po = resource.purchase_order_id;
      if (!((typeof po === 'string' && po.length) || (typeof po === 'number' && isFinite(po)))) return record(deny('POLICY_RESOURCE_INVALID'));
      for (const g of frozen) {
        if (g.actor_id !== actor.actor_id || g.action !== action) continue;
        if (g.purchase_order_ids && g.purchase_order_ids.indexOf(String(po)) < 0) continue;
        return record(Object.freeze({ effect: 'ALLOW', rule_id: g.rule_id, authority: SYNTHETIC_AUTHORITY }));
      }
      return record(deny('POLICY_DEFAULT_DENY'));
    }
  });
}

/** A policy that denies everything (the default when nothing is configured). Test: test/policy.test.ts. */
export const DENY_ALL: PolicyAdapter = Object.freeze({ decide: (): PolicyDecision => deny('POLICY_DEFAULT_DENY') });

// ------------------------------------------------------------------ P2-INTEGRATION-04 (agent D): service trust boundary
// Types shared by the public persist service (persist/src/service.ts) and the synthetic test adapters below.
// Still SYNTHETIC_NOT_FORMAL_AUTHORIZATION: no role names, no role defaults, nothing here is the Owner's RBAC.

/**
 * Actions the public service asks the policy about. The three PolicyAction values are the job's own; the other two
 * exist only so that their callers are DENIED by name: who may resolve a document HOLD and who may requeue a delivery
 * HOLD (C's km_delivery_hold_requeue) are OWNER_PENDING. A blank is never ALLOW.
 */
export type ServiceAction = PolicyAction | 'PO_DOCUMENT_HOLD_RESOLVE' | 'OUTBOX_DELIVERY_HOLD_REQUEUE';
export const OWNER_PENDING_ACTIONS: ReadonlyArray<ServiceAction> = Object.freeze(['PO_DOCUMENT_HOLD_RESOLVE', 'OUTBOX_DELIVERY_HOLD_REQUEUE'] as const);

/** Resource identity resolved INTERNALLY by the service from the database (never from the request body). */
export interface PolicyScope { readonly company_id: string | null; readonly warehouse_id: string | null; }
/** A PolicyResource plus the resolved scope. Structurally a PolicyResource, so every PolicyAdapter accepts it. */
export interface ScopedPolicyResource extends PolicyResource { readonly company_id?: string | null; readonly warehouse_id?: string | null; }
/** The policy shape the public service needs (a PolicyAdapter also satisfies it; it denies the extra actions). */
export interface ServicePolicy { decide(actor: Actor | null | undefined, action: ServiceAction, resource: ScopedPolicyResource): PolicyDecision; }
/**
 * Trusted identity adapter: turns an opaque credential carried by the call context into an authenticated actor, or
 * null (unknown / revoked / malformed). The service never trusts an `actor` object handed to it by the caller.
 */
export interface IdentityAdapter { authenticate(credential: unknown): Actor | null; }

const CRED_RE = /^SYN-CRED-[A-Za-z0-9._-]{1,64}$/;

/**
 * SYNTHETIC identity adapter: explicit credential -> SYN- actor map (no wildcard), with revoke() to simulate a
 * credential withdrawn between two calls. Unknown, revoked or non-string credentials authenticate as null.
 * Test: test/policy.test.ts "identity", persist/tests/authz_service.test.cjs.
 */
export function createSyntheticIdentity(entries: ReadonlyArray<{ readonly credential: string; readonly actor_id: string }>): IdentityAdapter & { readonly authority: typeof SYNTHETIC_AUTHORITY; revoke(credential: string): boolean } {
  if (!Array.isArray(entries)) throw new Error('IDENTITY_ENTRIES_INVALID');
  const map = new Map<string, Actor>();
  entries.forEach((e, i) => {
    if (!e || typeof e !== 'object' || typeof e.credential !== 'string' || !CRED_RE.test(e.credential)) throw new Error('IDENTITY_ENTRY_INVALID: credential must be SYN-CRED-* #' + i);
    if (map.has(e.credential)) throw new Error('IDENTITY_ENTRY_INVALID: duplicate credential #' + i);
    map.set(e.credential, syntheticActor(e.actor_id, true));
  });
  const revoked = new Set<string>();
  return Object.freeze({
    authority: SYNTHETIC_AUTHORITY,
    authenticate(credential: unknown): Actor | null {
      if (typeof credential !== 'string' || revoked.has(credential)) return null;
      return map.get(credential) ?? null;
    },
    revoke(credential: string): boolean { if (!map.has(credential)) return false; revoked.add(credential); return true; }
  });
}

/** One explicit SCOPED synthetic grant: actor x action x company list (x optional warehouse list). No wildcards. */
export interface ScopedGrant {
  readonly rule_id: string;
  readonly actor_id: string;
  readonly action: PolicyAction;
  /** explicit SYN- company ids; the resolved company of the PO must be one of them (a blank company never matches) */
  readonly company_ids: ReadonlyArray<string>;
  /** when present, the resolved warehouse of the PO must be one of them (a blank warehouse never matches) */
  readonly warehouse_ids?: ReadonlyArray<string>;
}
const SYN_SCOPE_RE = /^SYN-[A-Za-z0-9._-]{1,64}$/;
function scopeList(v: unknown, what: string, i: number): ReadonlyArray<string> {
  if (!Array.isArray(v) || !v.length) throw new Error('POLICY_GRANT_INVALID: ' + what + ' must be a non-empty list of explicit SYN- ids #' + i);
  const out: string[] = [];
  for (const x of v as ReadonlyArray<unknown>) {
    if (typeof x !== 'string' || !SYN_SCOPE_RE.test(x)) throw new Error('POLICY_GRANT_INVALID: ' + what + ' must be explicit SYN- ids (no wildcard / blank) #' + i);
    out.push(x);
  }
  return Object.freeze(out);
}

/**
 * SYNTHETIC scoped policy (default deny) for the service tests: company (and optionally warehouse) scope taken from
 * the resource the service resolved from the database; OWNER_PENDING actions are always denied and cannot be granted;
 * revoke(rule_id) simulates a role withdrawn between two calls (a replay re-checks and is then denied).
 * Test: test/policy.test.ts "scoped", persist/tests/authz_service.test.cjs.
 */
export function createSyntheticScopedPolicy(grants: ReadonlyArray<ScopedGrant>): ServicePolicy & { readonly authority: typeof SYNTHETIC_AUTHORITY; readonly decisions: ReadonlyArray<PolicyDecision>; revoke(ruleId: string): boolean } {
  if (!Array.isArray(grants)) throw new Error('POLICY_GRANTS_INVALID');
  const ids = new Set<string>();
  const frozen: ScopedGrant[] = grants.map((g, i) => {
    if (!g || typeof g !== 'object') throw new Error('POLICY_GRANT_INVALID: #' + i);
    if (typeof g.rule_id !== 'string' || !g.rule_id || ids.has(g.rule_id)) throw new Error('POLICY_GRANT_INVALID: rule_id #' + i);
    ids.add(g.rule_id);
    if (typeof g.actor_id !== 'string' || !SYN_ID_RE.test(g.actor_id)) throw new Error('POLICY_GRANT_INVALID: actor_id must be an explicit SYN-* id (no wildcard) #' + i);
    if ((OWNER_PENDING_ACTIONS as ReadonlyArray<unknown>).indexOf(g.action) >= 0) throw new Error('POLICY_GRANT_REFUSED_OWNER_PENDING: ' + String(g.action) + ' #' + i);
    if (ACTIONS.indexOf(g.action) < 0) throw new Error('POLICY_GRANT_INVALID: action #' + i);
    const company_ids = scopeList(g.company_ids, 'company_ids', i);
    if (g.warehouse_ids !== undefined) return Object.freeze({ rule_id: g.rule_id, actor_id: g.actor_id, action: g.action, company_ids, warehouse_ids: scopeList(g.warehouse_ids, 'warehouse_ids', i) });
    return Object.freeze({ rule_id: g.rule_id, actor_id: g.actor_id, action: g.action, company_ids });
  });
  const revoked = new Set<string>();
  const decisions: PolicyDecision[] = [];
  const record = (d: PolicyDecision): PolicyDecision => { decisions.push(d); return d; };
  return Object.freeze({
    authority: SYNTHETIC_AUTHORITY,
    decisions,
    revoke(ruleId: string): boolean { if (!ids.has(ruleId)) return false; revoked.add(ruleId); return true; },
    decide(actor: Actor | null | undefined, action: ServiceAction, resource: ScopedPolicyResource): PolicyDecision {
      if (!actor || typeof actor !== 'object') return record(deny('POLICY_NO_ACTOR'));
      if (actor.authenticated !== true) return record(deny('POLICY_UNAUTHENTICATED'));
      if (typeof actor.actor_id !== 'string' || !SYN_ID_RE.test(actor.actor_id)) return record(deny('POLICY_ACTOR_NOT_SYNTHETIC'));
      if ((OWNER_PENDING_ACTIONS as ReadonlyArray<unknown>).indexOf(action) >= 0) return record(deny('OWNER_PENDING_DEFAULT_DENY'));
      const act = ACTIONS.find((a) => a === action);
      if (act === undefined) return record(deny('POLICY_ACTION_UNKNOWN'));
      if (!resource || typeof resource !== 'object') return record(deny('POLICY_RESOURCE_INVALID'));
      const po = resource.purchase_order_id;
      if (!((typeof po === 'string' && po.length) || (typeof po === 'number' && isFinite(po)))) return record(deny('POLICY_RESOURCE_INVALID'));
      const co = resource.company_id, wh = resource.warehouse_id;
      if (typeof co !== 'string' || !co) return record(deny('POLICY_SCOPE_UNRESOLVED'));
      for (const g of frozen) {
        if (revoked.has(g.rule_id) || g.actor_id !== actor.actor_id || g.action !== act) continue;
        if (g.company_ids.indexOf(co) < 0) continue;
        if (g.warehouse_ids && (typeof wh !== 'string' || !wh || g.warehouse_ids.indexOf(wh) < 0)) continue;
        return record(Object.freeze({ effect: 'ALLOW', rule_id: g.rule_id, authority: SYNTHETIC_AUTHORITY }));
      }
      return record(deny('POLICY_DEFAULT_DENY'));
    }
  });
}
