// C0-SKU-INTERACTIONS-1 — measurement write contract (Owner D01/D02/D03; audit IA02/IA03, DA09, DE09, UN05/06/09/10).
//
//   * Add / Edit input is kg and cm ONLY. g / lb / inch exist only as system-computed display options (frontend km-sku-units.js).
//   * Values travel as decimal TEXT (never a JS float): finite, non-negative, at most numeric(18,4) — 14 integer digits, 4 decimals.
//     More than 4 decimals is REFUSED (PRECISION_EXCEEDED), never rounded; so kg resolution is 0.1 g and nothing silently becomes 0.
//   * Minimal change groups: each size triple + its unit, and each weight + its unit, travel separately. A group that is not in the
//     request is not written (stored values and units stay byte-identical). Changing the item length never rewrites a weight.
//   * item_size and item_size_2 share item_dimension_unit (Owner D03). When the stored shared unit is not cm (R2: including null /
//     blank / unrecognised) and the other set holds
//     values, both sets must be sent together (the client converts the untouched set exactly or refuses) — ITEM_UNIT_SHARED.
//   * A stored unit outside the known legacy set is kept and flagged; overwriting that group needs every value of the group plus an
//     explicit acknowledgement (UNIT_UNKNOWN_ACK_REQUIRED). It never blocks unrelated fields.
//   * units_per_carton: empty = not set; otherwise a positive integer (no 0, no decimals).
export const DECIMAL_RE = /^(0|[1-9][0-9]{0,13})(\.[0-9]{1,4})?$/;
const OVERLONG_RE = /^(0|[1-9][0-9]*)\.[0-9]{5,}$/;
export const KNOWN_DIM_UNITS: readonly string[] = ['cm', 'in'];
export const KNOWN_WEIGHT_UNITS: readonly string[] = ['kg', 'g', 'lb'];

export type SizeGroup = 'item_size' | 'item_size_2' | 'package_size' | 'carton_size';
export type WeightGroup = 'item_weight' | 'package_weight' | 'carton_weight';
export type MeasureGroup = SizeGroup | WeightGroup;
export const SIZE_GROUPS: Readonly<Record<SizeGroup, { l: string; w: string; h: string; unit: string }>> = Object.freeze({
  item_size: { l: 'item_length', w: 'item_width', h: 'item_height', unit: 'item_dimension_unit' },
  item_size_2: { l: 'item_length_2', w: 'item_width_2', h: 'item_height_2', unit: 'item_dimension_unit' },
  package_size: { l: 'package_length', w: 'package_width', h: 'package_height', unit: 'package_dimension_unit' },
  carton_size: { l: 'carton_length', w: 'carton_width', h: 'carton_height', unit: 'carton_dimension_unit' },
});
export const WEIGHT_GROUPS: Readonly<Record<WeightGroup, { v: string; unit: string }>> = Object.freeze({
  item_weight: { v: 'item_weight', unit: 'item_weight_unit' },
  package_weight: { v: 'package_weight', unit: 'package_weight_unit' },
  carton_weight: { v: 'carton_weight', unit: 'carton_weight_unit' },
});
export const MEASURE_GROUPS: readonly MeasureGroup[] = [...Object.keys(SIZE_GROUPS), ...Object.keys(WEIGHT_GROUPS)] as MeasureGroup[];

export type DecimalCheck = { ok: true; value: string | null } | { ok: false; code: 'DECIMAL_MUST_BE_TEXT' | 'DECIMAL_INVALID' | 'PRECISION_EXCEEDED' | 'NEGATIVE_NOT_ALLOWED' | 'RANGE_EXCEEDED' };
/** null / '' = not set. Text only: a JSON number is refused so no float ever reaches the store. */
export function checkDecimal(v: unknown): DecimalCheck {
  if (v === null) return { ok: true, value: null };
  if (typeof v !== 'string') return { ok: false, code: 'DECIMAL_MUST_BE_TEXT' };
  const t = v.trim();
  if (t === '') return { ok: true, value: null };
  if (/^-/.test(t)) return { ok: false, code: 'NEGATIVE_NOT_ALLOWED' };
  if (OVERLONG_RE.test(t)) return { ok: false, code: 'PRECISION_EXCEEDED' };
  if (/^[1-9][0-9]{14,}(\.[0-9]{1,4})?$/.test(t)) return { ok: false, code: 'RANGE_EXCEEDED' };   // numeric(18,4): at most 14 integer digits
  if (!DECIMAL_RE.test(t)) return { ok: false, code: 'DECIMAL_INVALID' };       // 7abc, 1e3, .5, 01, NaN, Infinity, spaces inside
  return { ok: true, value: t };
}
export function checkUnitsPerCarton(v: unknown): { ok: true; value: string | null } | { ok: false; code: 'UNITS_PER_CARTON_INVALID' | 'DECIMAL_MUST_BE_TEXT' } {
  if (v === null) return { ok: true, value: null };
  if (typeof v !== 'string') return { ok: false, code: 'DECIMAL_MUST_BE_TEXT' };
  const t = v.trim();
  if (t === '') return { ok: true, value: null };
  return /^[1-9][0-9]{0,8}$/.test(t) ? { ok: true, value: t } : { ok: false, code: 'UNITS_PER_CARTON_INVALID' };
}

export interface MeasureProblem { field: string; code: string }
/** R2: "a stored value exists" — null / undefined / '' / whitespace are absent; anything else (including 0 and invalid text) is present. */
export function hasStoredValue(v: unknown): boolean { return v !== null && v !== undefined && String(v).trim() !== ''; }
/** Validate one requested group. Returns the column -> value writes, or problems. `stored` is the current row (for edit) or null (create). */
export function measureWrites(group: MeasureGroup, input: unknown, stored: Readonly<Record<string, unknown>> | null,
  ack: readonly string[]): { writes: Record<string, string | null>; problems: MeasureProblem[] } {
  const problems: MeasureProblem[] = [], writes: Record<string, string | null> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { writes, problems: [{ field: group, code: 'GROUP_INVALID' }] };
  const o = input as Record<string, unknown>;
  const isSize = group in SIZE_GROUPS;
  const keys = isSize ? ['length', 'width', 'height', 'unit'] : ['value', 'unit'];
  for (const k of Object.keys(o)) if (!keys.includes(k)) problems.push({ field: group + '.' + k, code: 'FIELD_UNKNOWN' });
  for (const k of keys) if (!(k in o)) problems.push({ field: group + '.' + k, code: 'GROUP_INCOMPLETE' });
  if (problems.length) return { writes, problems };
  const cols = isSize ? SIZE_GROUPS[group as SizeGroup] : WEIGHT_GROUPS[group as WeightGroup];
  const vals: (string | null)[] = [];
  const pairs: [string, string][] = isSize ? [['length', (cols as { l: string }).l], ['width', (cols as { w: string }).w], ['height', (cols as { h: string }).h]] : [['value', (cols as { v: string }).v]];
  for (const [k, col] of pairs) {
    const c = checkDecimal(o[k]);
    if (!c.ok) problems.push({ field: group + '.' + k, code: c.code }); else { writes[col] = c.value; vals.push(c.value); }
  }
  const want = isSize ? 'cm' : 'kg';
  const anyValue = vals.some(v => v !== null);
  if (o['unit'] !== want && !(o['unit'] === null && !anyValue)) problems.push({ field: group + '.unit', code: isSize ? 'INPUT_UNIT_MUST_BE_CM' : 'INPUT_UNIT_MUST_BE_KG' });
  // stored unit known?
  const storedUnit = stored ? stored[cols.unit] : null;
  const storedText = typeof storedUnit === 'string' && storedUnit.trim() !== '' ? storedUnit.trim() : null;
  const known = isSize ? KNOWN_DIM_UNITS : KNOWN_WEIGHT_UNITS;
  // R2 (MI2-01): a stored value under a null / '' / whitespace unit is as unknown as an unrecognised unit (decided from "a stored
  // value exists", never from truthiness of the unit) — overwriting it needs the same acknowledgement the form asks for.
  const storedHasValue = stored ? pairs.some(([, col]) => hasStoredValue(stored[col])) : false;
  const unknownStored = storedText !== null ? !known.includes(storedText.toLowerCase()) : storedHasValue;
  if (unknownStored && !ack.includes(group)) problems.push({ field: group, code: 'UNIT_UNKNOWN_ACK_REQUIRED' });
  if (!problems.length) writes[cols.unit] = anyValue ? want : null;
  return { writes, problems };
}

/** Shared item unit rule (D03): applied after every group was validated. */
export function itemUnitProblems(groups: readonly MeasureGroup[], stored: Readonly<Record<string, unknown>> | null): MeasureProblem[] {
  const hasA = groups.includes('item_size'), hasB = groups.includes('item_size_2');
  if (!stored || (!hasA && !hasB) || (hasA && hasB)) return [];
  const u = stored['item_dimension_unit'];
  const unit = typeof u === 'string' && u.trim() !== '' ? u.trim().toLowerCase() : null;
  // R2 (MI2-01): only a stored 'cm' is safe to share. null / '' / whitespace / unrecognised / 'in' all mean the other set's stored
  // values would be relabelled cm by the writer, so the other set must travel too (the writer never guesses, clears or rounds it).
  if (unit === 'cm') return [];
  const other = hasA ? SIZE_GROUPS.item_size_2 : SIZE_GROUPS.item_size;
  const otherHasValues = [other.l, other.w, other.h].some(c => hasStoredValue(stored[c]));
  return otherHasValues ? [{ field: hasA ? 'item_size_2' : 'item_size', code: 'ITEM_UNIT_SHARED_SEND_BOTH_SETS' }] : [];
}
