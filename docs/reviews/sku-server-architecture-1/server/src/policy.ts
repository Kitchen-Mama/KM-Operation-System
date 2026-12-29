// Authorisation policy for the SKU Details + SKU Handbook read slice. Pure; the principal comes from the adapter only.
//
// Owner ten-role answer (2026-12-24, outputs/auth-dev-source-1-codex-review-20261224/owner-sku-policy.json), scope =
// SKU Details / SKU Handbook GENERAL content only:
//   read                operations_specialist, shipping, operations_purchasing_manager, purchasing, finance, ceo, cfo, coo
//   add / edit / read   pm          (add / edit: recorded future policy, DISABLED — no writer exists in this slice)
//   admin, import, ...  admin       (import / add / edit: recorded future policy, DISABLED — no endpoint exists)
// Shared SKU master and Product Features are readable by ACTIVE + a trusted role. They do NOT require any site grant
// (SOURCE-1 required one; that was a wrong binding). Site data (listings) still requires the site grant — and the
// listing slice is not wired at all. Sensitive field groups (price etc.) have NO capability here: default deny.
// The map is SKU-only: it grants nothing in any other ERP module, for any role.
import type { Principal } from './principal.ts';

export const KM_ROLES = ['operations_specialist', 'shipping', 'operations_purchasing_manager', 'purchasing', 'finance', 'ceo', 'cfo', 'coo', 'pm', 'admin'] as const;
export type KmRole = (typeof KM_ROLES)[number];
export const isKmRole = (r: string): r is KmRole => (KM_ROLES as readonly string[]).includes(r);

export type Capability = 'sku.general.read' | 'sku.listing.read' | 'sku.general.write' | 'sku.feature.write' | 'sku.import.preview';
export type CapabilityMap = Readonly<Partial<Record<KmRole, readonly Capability[]>>>;

/** ACTIVE map for this slice: every one of the ten roles reads SKU general content; nothing else. */
export const SKU_GENERAL_READ_MAP: CapabilityMap = Object.freeze(Object.fromEntries(KM_ROLES.map(r => [r, Object.freeze(['sku.general.read'] as const)])) as CapabilityMap);

/** C0-SKU-INTERACTIONS-1 (Owner ten-role policy, unchanged): ten roles read general content; pm + admin add / edit general SKU content
 *  and maintain Product Feature copy (D06). No role holds a price / currency capability (C01 undecided: default deny); import, delete,
 *  Regional / Tax, supplier and inventory writers do not exist. Used ONLY by the offline in-memory composition of this candidate —
 *  the real start (full-api-compose.ts) keeps SKU_GENERAL_READ_MAP and exposes no writer route. */
export const SKU_INTERACTIONS_MAP: CapabilityMap = Object.freeze(Object.fromEntries(KM_ROLES.map(r => [r, Object.freeze(
  (r === 'admin' ? ['sku.general.read', 'sku.general.write', 'sku.feature.write', 'sku.import.preview'] : r === 'pm' ? ['sku.general.read', 'sku.general.write', 'sku.feature.write'] : ['sku.general.read']) as Capability[])])) as CapabilityMap);
/* R1 (EX06 / AC03 / DR12): 'sku.import.preview' = admin only. It is a UI capability for reading a LOCAL CSV the admin chose and
 *  validating it in the browser; there is NO import route on any server (EX07 real batch import stays excluded). Export of the status
 *  template needs only 'sku.general.read' (all ten roles) and uses the ordinary read routes. */
/** the capabilities a principal holds under a map (ACTIVE only; unknown role strings carry nothing) */
export function capabilitiesOf(p: Principal, map: CapabilityMap): Capability[] {
  if (p.status !== 'ACTIVE') return [];
  const s = new Set<Capability>();
  for (const r of p.roles) if (isKmRole(r)) for (const c of map[r] ?? []) s.add(c);
  return [...s].sort();
}

/** Recorded future policy — NOT consulted by any gate. Implementing it is a separate, separately verified slice. */
export const FUTURE_DISABLED_POLICY = Object.freeze({
  pm: Object.freeze(['sku.master.add', 'sku.master.edit']),
  admin: Object.freeze(['sku.master.add', 'sku.master.edit', 'sku.import', 'admin']),
  status: 'DISABLED_NOT_IMPLEMENTED' as const,
});

export type Gate = { ok: true } | { ok: false; status: number; code: string };

export function requireActive(p: Principal): Gate {
  return p.status === 'ACTIVE' ? { ok: true } : { ok: false, status: 403, code: 'USER_NOT_ACTIVE' };
}
/** Unknown role strings carry no capability. An empty map is not "allow": it is POLICY_UNDECIDED. */
export function requireCapability(p: Principal, cap: Capability, map: CapabilityMap): Gate {
  if (Object.keys(map).length === 0) return { ok: false, status: 403, code: 'CAPABILITY_POLICY_UNDECIDED' };
  return p.roles.some(r => isKmRole(r) && (map[r] ?? []).includes(cap)) ? { ok: true } : { ok: false, status: 403, code: 'CAPABILITY_MISSING' };
}
export function siteVisible(p: Principal, siteId: string): boolean {
  return p.status === 'ACTIVE' && p.siteIds.includes(siteId);
}
