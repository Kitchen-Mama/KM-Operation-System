// C0-SKU-INTERACTIONS-1 — the ONE lifecycle reading used by the read model (group / filter / options / stats / sort) and the writer.
//
// Owner (sku-interaction-owner-decisions-2, 2026-12-26):
//   * four formal groups: Upcoming SKU, Running in the Market, Phasing Out, Closure (the Live canonical strings are the new-write values);
//   * EOL is a compatibility ALIAS of Phasing Out (display / group / filter / options / stats all treat it as Phasing Out);
//   * Closure = a product / production proposal that was closed (will not be produced); it is NOT EOL and NOT Running;
//   * unknown or blank stays as recorded and is marked unmapped — never Running.
// Known aliases come from the Live mapping (sku-overrides.js mapStatusToLifecycle) MINUS its default-to-Running branch.
// The stored text is never rewritten by reading: only an explicit lifecycle choice in a write sends a canonical value.
export const LIFECYCLE_GROUPS = ['UPCOMING', 'RUNNING', 'PHASING_OUT', 'CLOSURE'] as const;
export type LifecycleFormal = (typeof LIFECYCLE_GROUPS)[number];
export type LifecycleGroup = LifecycleFormal | 'UNMAPPED' | 'BLANK';
export const ALL_LIFECYCLE_GROUPS: readonly LifecycleGroup[] = [...LIFECYCLE_GROUPS, 'UNMAPPED', 'BLANK'];

/** canonical value written by an explicit new choice (the Live canonical strings). No "EOL" option, no "Other". */
export const CANONICAL: Readonly<Record<LifecycleFormal, string>> = Object.freeze({
  UPCOMING: 'Upcoming SKU', RUNNING: 'Running in the Market', PHASING_OUT: 'Phasing Out', CLOSURE: 'Closure',
});
export const CANONICAL_VALUES: readonly string[] = Object.freeze(LIFECYCLE_GROUPS.map(g => CANONICAL[g]));

const ALIASES: Readonly<Record<string, LifecycleFormal>> = Object.freeze({
  'upcoming': 'UPCOMING', 'upcoming sku': 'UPCOMING',
  'active': 'RUNNING', 'running': 'RUNNING', 'running in the market': 'RUNNING',
  'phasing out': 'PHASING_OUT', 'phasing': 'PHASING_OUT', 'eol': 'PHASING_OUT',
  'closure': 'CLOSURE', 'closed': 'CLOSURE',
});

export interface LifecycleView {
  raw: string | null;             // exactly as stored (trimmed); null when blank / not text
  group: LifecycleGroup;
  canonical: string | null;       // the formal display value for a mapped group; null for UNMAPPED / BLANK
  alias: boolean;                 // stored text differs from the canonical string (e.g. EOL, Active)
}
export function lifecycleView(v: unknown): LifecycleView {
  if (typeof v !== 'string' || v.trim() === '') return { raw: null, group: 'BLANK', canonical: null, alias: false };
  const raw = v.trim();
  const g = Object.prototype.hasOwnProperty.call(ALIASES, raw.toLowerCase()) ? ALIASES[raw.toLowerCase()] : undefined;
  if (!g) return { raw, group: 'UNMAPPED', canonical: null, alias: false };
  return { raw, group: g, canonical: CANONICAL[g], alias: raw !== CANONICAL[g] };
}
export const isLifecycleGroup = (s: string): s is LifecycleGroup => (ALL_LIFECYCLE_GROUPS as readonly string[]).includes(s);

/** A write may only send one of the four canonical strings exactly (EOL / Active / free text are refused, never mapped on write). */
export function canonicalChoice(v: unknown): { ok: true; value: string; group: LifecycleFormal } | { ok: false } {
  if (typeof v !== 'string') return { ok: false };
  const g = LIFECYCLE_GROUPS.find(x => CANONICAL[x] === v);
  return g ? { ok: true, value: v, group: g } : { ok: false };
}
