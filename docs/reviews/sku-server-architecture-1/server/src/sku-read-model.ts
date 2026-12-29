// Pure read model for SKU Details + SKU Handbook (and the disabled listing slice). Input: integrity indexes. Output:
// DTOs built ONLY from GENERAL columns (contract/projection.ts) — PRICE_SENSITIVE and other groups are never read here.
// Paging: stable sort + opaque keyset cursor bound to the exact query AND the source revision it was issued at
// (PACK-1, ADS2-I01): a cursor from another query is CURSOR_MISMATCH; a cursor from another revision is CURSOR_STALE —
// the next page of a list that changed underneath is refused, never stitched onto a different generation.
import type { Row, SharedIndexes, ListingIndexes, QuarantineReason } from './integrity.ts';
import { featureKey, idOf, foldKey, seriesRefForSeries, seriesRefForSku } from './integrity.ts';
import { canonicalLanguage } from './language.ts';
import { GROUPS } from './contract/projection.ts';
import { lifecycleView, isLifecycleGroup, ALL_LIFECYCLE_GROUPS, LIFECYCLE_GROUPS, CANONICAL } from './lifecycle.ts';
import type { LifecycleGroup } from './lifecycle.ts';
import { parseTags, imageRef } from './sku-writer.ts';

// C0-SKU-INTERACTIONS-1 additions (all additive; existing fields and single-value filters keep their meaning):
//   * natural SKU / name order (SKU2 before SKU10) over the WHOLE matching set, and the keyset cursor uses the SAME comparator;
//   * multi-select filters: categories (OR), lifecycle_groups (OR, EOL counted as Phasing Out), series_ids (OR); AND across filters;
//   * the single `lifecycle` filter is group-aware for known aliases (EOL finds Phasing Out rows and vice versa); unknown text = exact;
//   * search covers SKU, English and Chinese name; with an explicit content_language it also covers that language's Handbook text
//     of the SKU's series (title / description / bullets / keyword) — never another language, never a fallback;
//   * page.totalMatching = rows matching the filters (whole authorised set), for "n of N" counts;
//   * DTO gains lifecycleView (raw + group, never rewritten) and magnet (raw + Boolean reading, unknown kept as raw).
/** Magnet Boolean reading over the Dev text column (IA12): explicit tokens only, never truthiness; unknown keeps the raw text. */
export function magnetReading(v: unknown): { raw: string | null; value: boolean | null; recognized: boolean } {
  if (v === true) return { raw: 'true', value: true, recognized: true };
  if (v === false) return { raw: 'false', value: false, recognized: true };
  if (typeof v !== 'string' || v.trim() === '') return { raw: null, value: null, recognized: true };
  const s = v.trim().toLowerCase();
  if (['true', 'yes', 'y', '1', 'magnetic'].includes(s)) return { raw: v.trim(), value: true, recognized: true };
  if (['false', 'no', 'n', '0', 'no_magnet'].includes(s)) return { raw: v.trim(), value: false, recognized: true };
  return { raw: v.trim(), value: null, recognized: false };
}
/** Natural order key compare (inputs are already case-folded): digit runs compare by numeric value (SKU2 < SKU10), text runs by code
 *  unit; a shorter run list (a prefix) sorts first. Leading zeros (001 vs 1) decide ONLY when everything else is equal — they are
 *  remembered, not returned at once (first-run defect: SYN-001 vs syn-1b was decided by the zeros instead of the trailing "b").
 *  Final tie: the whole text. Deterministic, no locale / ICU dependence. */
export function naturalCompare(a: string, b: string): number {
  const ra = a.match(/[0-9]+|[^0-9]+/g) ?? [], rb = b.match(/[0-9]+|[^0-9]+/g) ?? [];
  let zeros = 0;
  for (let i = 0; i < Math.min(ra.length, rb.length); i++) {
    const x = ra[i] as string, y = rb[i] as string;
    const dx = /^[0-9]/.test(x), dy = /^[0-9]/.test(y);
    if (dx && dy) {
      const sx = x.replace(/^0+(?=[0-9])/, ''), sy = y.replace(/^0+(?=[0-9])/, '');
      if (sx.length !== sy.length) return sx.length < sy.length ? -1 : 1;
      if (sx !== sy) return sx < sy ? -1 : 1;
      if (zeros === 0 && x.length !== y.length) zeros = x.length < y.length ? -1 : 1;
    } else if (x !== y) return x < y ? -1 : 1;
  }
  if (ra.length !== rb.length) return ra.length < rb.length ? -1 : 1;
  if (zeros !== 0) return zeros;
  return a < b ? -1 : a > b ? 1 : 0;
}

type SkuCol = keyof typeof GROUPS.sku_details;
type FeatCol = keyof typeof GROUPS.product_features;
type ListCol = keyof typeof GROUPS.marketplace_skus;

/** Read a column ONLY if it is GENERAL; any other group throws (a programming error, caught by tests and mutants). */
function gen<T extends 'sku_details' | 'product_features' | 'marketplace_skus'>(t: T, r: Row, c: keyof (typeof GROUPS)[T]): unknown {
  if ((GROUPS[t] as Record<string, string>)[c as string] !== 'GENERAL') throw new Error('NON_GENERAL_COLUMN_READ ' + t + '.' + String(c));
  return r[c as string];
}
const txt = (v: unknown): string | null => (typeof v === 'string' ? (v.trim() === '' ? null : v) : null);
const dec = (v: unknown): string | null => (typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export function skuDto(r: Row, ix: SharedIndexes) {
  const g = (c: SkuCol) => gen('sku_details', r, c);
  const dims = (l: SkuCol, w: SkuCol, h: SkuCol, u: SkuCol) => ({ length: dec(g(l)), width: dec(g(w)), height: dec(g(h)), unit: txt(g(u)) });
  return {
    skuId: idOf(g('sku_id')) as string,
    sku: txt(g('sku')),
    productName: txt(g('product_name')),
    productNameCn: txt(g('product_name_cn')),
    category: txt(g('category')),
    inventoryCondition: g('inventory_condition') as 'NEW' | 'LIKE_NEW',
    series: seriesRefForSku(r, ix),
    lifecycle: txt(g('lifecycle')),
    imageUrl: txt(g('image_url')),
    gs1: { code: txt(g('gs1_code')), type: txt(g('gs1_type')) },
    item: dims('item_length', 'item_width', 'item_height', 'item_dimension_unit'),
    item2: dims('item_length_2', 'item_width_2', 'item_height_2', 'item_dimension_unit'),
    itemWeight: { value: dec(g('item_weight')), unit: txt(g('item_weight_unit')) },
    package: dims('package_length', 'package_width', 'package_height', 'package_dimension_unit'),
    packageWeight: { value: dec(g('package_weight')), unit: txt(g('package_weight_unit')) },
    carton: dims('carton_length', 'carton_width', 'carton_height', 'carton_dimension_unit'),
    cartonWeight: { value: dec(g('carton_weight')), unit: txt(g('carton_weight_unit')) },
    unitsPerCarton: dec(g('units_per_carton')),
    productUse: txt(g('product_use')),
    material: txt(g('material')),
    batteryType: txt(g('battery_type')),
    magnetType: txt(g('magnet_type')),
    productManager: txt(g('product_manager')),          // a label, not an authorisation identity
    createdAt: txt(g('created_at')),
    updatedAt: txt(g('updated_at')),
    lifecycleView: lifecycleView(g('lifecycle')),        // C0: raw kept; EOL -> PHASING_OUT; unknown -> UNMAPPED (never RUNNING)
    magnet: magnetReading(g('magnet_type')),              // C0 IA12: Boolean meaning over the Dev text column
    materialTags: parseTags(g('material')),               // C0 IA06: canonical ' + ' split only; anything else = one legacy chip
    productUseTags: parseTags(g('product_use')),
    image: imageView(g('image_url')),                     // C0 DA10: reference state; the server never fetches it
  };
}
/** image reference state for display: ASSET (same-origin allow-listed path, may display), EXTERNAL (stored, not displayed: CSP img-src 'self'),
 *  INVALID (legacy text that the writer would refuse; shown as text, never as an <img>), NONE. */
export function imageView(v: unknown): { ref: string | null; kind: 'NONE' | 'ASSET' | 'EXTERNAL' | 'INVALID' } {
  const r = imageRef(v);
  if (!r.ok) return { ref: typeof v === 'string' ? v : null, kind: 'INVALID' };
  return { ref: r.value, kind: r.kind };
}
/** sku_details columns the DTO reads (for the exhaustiveness test). */
export const SKU_DTO_COLUMNS: readonly SkuCol[] = ['sku_id', 'sku', 'product_name', 'product_name_cn', 'category', 'inventory_condition', 'series', 'series_id',
  'lifecycle', 'image_url', 'gs1_code', 'gs1_type', 'item_length', 'item_width', 'item_height', 'item_dimension_unit', 'item_length_2', 'item_width_2',
  'item_height_2', 'item_weight', 'item_weight_unit', 'package_length', 'package_width', 'package_height', 'package_dimension_unit', 'package_weight',
  'package_weight_unit', 'carton_length', 'carton_width', 'carton_height', 'carton_dimension_unit', 'carton_weight', 'carton_weight_unit',
  'units_per_carton', 'product_use', 'material', 'battery_type', 'magnet_type', 'product_manager', 'created_at', 'updated_at'];

export function featureDto(r: Row, ix: SharedIndexes) {
  const g = (c: FeatCol) => gen('product_features', r, c);
  const sid = idOf(g('series_id')) as string;
  const lang = canonicalLanguage(g('language'));
  const bullets: { position: number; text: string }[] = [];
  (['bullet_point_1', 'bullet_point_2', 'bullet_point_3', 'bullet_point_4', 'bullet_point_5', 'bullet_point_6', 'bullet_point_7'] as const)
    .forEach((c, i) => { const t = txt(g(c)); if (t !== null) bullets.push({ position: i + 1, text: t.trim() }); });
  return {
    featureId: idOf(g('feature_id')) as string,
    seriesId: sid,
    series: seriesRefForSeries(sid, ix),
    language: lang.ok ? lang.value : null,
    productTitle: txt(g('product_title')),
    productDescription: txt(g('product_description')),
    bulletPoints: bullets,
    genericKeyword: txt(g('generic_keyword')),
    createdAt: txt(g('created_at')),
    updatedAt: txt(g('updated_at')),
  };
}

// ------------------------------------------------------------------ SKU list: filters, sort, cursor
export interface SkuQuery {
  q: string | null; category: string | null; lifecycle: string | null; condition: 'NEW' | 'LIKE_NEW' | null; sort: 'sku' | 'product_name'; limit: number; cursor: string | null;
  categories?: readonly string[] | null; lifecycleGroups?: readonly LifecycleGroup[] | null; seriesIds?: readonly string[] | null; contentLanguage?: string | null;
}
export type ListAnswer =
  | { ok: true; items: ReturnType<typeof skuDto>[]; page: { limit: number; nextCursor: string | null; returned: number; totalMatching: number }; quarantined: { id: string; reasons: QuarantineReason[] }[] | null; blankIdRows: number | null }
  | { ok: false; code: 'CURSOR_INVALID' | 'CURSOR_MISMATCH' | 'CURSOR_STALE' };

// base64url over UTF-8 with Web-standard btoa/atob (no Buffer: @types/node is not installed). Round-trip checked.
const b64 = (s: string): string => {
  let bin = ''; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s: string): string | null => {
  if (!/^[A-Za-z0-9_-]{1,2048}$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    const t = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
    return b64(t) === s ? t : null;
  } catch { return null; }
};
const setKey = (a: readonly string[] | null | undefined, fold: boolean): string => a ? [...new Set(a.map(x => fold ? x.trim().toLowerCase() : x.trim()))].sort().join('\u0002') : '';
export function queryKey(q: SkuQuery): string {
  const base = [q.q === null ? '' : q.q.trim().toLowerCase(), q.category === null ? '' : q.category.trim().toLowerCase(),
    q.lifecycle === null ? '' : q.lifecycle.trim().toLowerCase(), q.condition ?? '', q.sort];
  // C0: the multi filters / content language join the key only when used, so a pre-C0 cursor keeps its exact key
  const extra = [setKey(q.categories, true), setKey(q.lifecycleGroups, false), setKey(q.seriesIds, false), q.contentLanguage ?? ''];
  return (extra.some(x => x !== '') ? base.concat(['C0'], extra) : base).join('\u0001');
}
const BLANK_LAST = '\uffff';
function sortValue(r: Row, sort: SkuQuery['sort']): string { const v = foldKey(sort === 'sku' ? r['sku'] : r['product_name']); return v ?? BLANK_LAST; }   // blanks last
/** C0 IA11/DR15: natural order on the sort value, then the stable id — one comparator for the whole set AND the cursor. */
function cmp(a: [string, string], b: [string, string]): number {
  if (a[0] !== b[0]) { if (a[0] === BLANK_LAST) return 1; if (b[0] === BLANK_LAST) return -1; const n = naturalCompare(a[0], b[0]); if (n !== 0) return n; }
  return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
}
/** single `lifecycle` filter: a known alias / canonical text filters its GROUP (EOL <-> Phasing Out); other text matches exactly (folded). */
function lifecycleMatch(v: unknown, want: string | null): boolean {
  if (want === null) return true;
  const w = lifecycleView(want);
  if (w.group !== 'UNMAPPED' && w.group !== 'BLANK') return lifecycleView(v).group === w.group;
  return foldKey(v) === want.trim().toLowerCase();
}
function featureText(r: Row): string {
  return ['product_title', 'product_description', 'bullet_point_1', 'bullet_point_2', 'bullet_point_3', 'bullet_point_4', 'bullet_point_5', 'bullet_point_6', 'bullet_point_7', 'generic_keyword']
    .map(c => { const v = gen('product_features', r, c as FeatCol); return typeof v === 'string' ? v.toLowerCase() : ''; }).join('\n');
}

export function listSkus(ix: SharedIndexes, q: SkuQuery, revision: string): ListAnswer {
  let after: [string, string] | null = null;
  if (q.cursor !== null) {
    const raw = unb64(q.cursor); let c: unknown = null;
    try { c = raw === null ? null : JSON.parse(raw); } catch { c = null; }
    const o = c as { k?: unknown; a?: unknown; i?: unknown; r?: unknown } | null;
    if (!o || typeof o.k !== 'string' || typeof o.a !== 'string' || typeof o.i !== 'string' || typeof o.r !== 'string') return { ok: false, code: 'CURSOR_INVALID' };
    if (o.k !== queryKey(q)) return { ok: false, code: 'CURSOR_MISMATCH' };
    if (o.r !== revision) return { ok: false, code: 'CURSOR_STALE' };
    after = [o.a, o.i];
  }
  const needle = q.q === null ? null : q.q.trim().toLowerCase();
  const eqf = (v: unknown, want: string | null) => want === null || foldKey(v) === want.trim().toLowerCase();
  const cats = q.categories && q.categories.length ? new Set(q.categories.map(x => x.trim().toLowerCase())) : null;
  const groups = q.lifecycleGroups && q.lifecycleGroups.length ? new Set(q.lifecycleGroups) : null;
  const series = q.seriesIds && q.seriesIds.length ? new Set(q.seriesIds.map(x => x.trim())) : null;
  const lang = q.contentLanguage ? canonicalLanguage(q.contentLanguage) : null;
  const contentHit = (r: Row): boolean => {
    if (!lang || !lang.ok || needle === null || needle === '') return false;
    const sid = idOf(r['series_id']); if (sid === null || !ix.series.has(sid)) return false;
    const k = featureKey(sid, lang.value); if (ix.ambiguousFeatureKeys.has(k)) return false;
    const f = ix.features.get(k); return f ? featureText(f).includes(needle) : false;
  };
  const textHit = (r: Row): boolean => needle === null || needle === '' || (foldKey(r['sku']) ?? '').includes(needle) || (foldKey(r['product_name']) ?? '').includes(needle)
    || (foldKey(r['product_name_cn']) ?? '').includes(needle) || contentHit(r);
  const rows = [...ix.skus.entries()].filter(([, r]) =>
    textHit(r) && eqf(r['category'], q.category) && lifecycleMatch(r['lifecycle'], q.lifecycle) && (q.condition === null || r['inventory_condition'] === q.condition)
    && (cats === null || cats.has(foldKey(r['category']) ?? '\u0000')) && (groups === null || groups.has(lifecycleView(r['lifecycle']).group))
    && (series === null || series.has(idOf(r['series_id']) ?? '\u0000')))
    .map(([id, r]) => ({ id, r, k: [sortValue(r, q.sort), id] as [string, string] }))
    .sort((a, b) => cmp(a.k, b.k));
  const start = after === null ? 0 : rows.findIndex(x => cmp(x.k, after as [string, string]) > 0);
  const slice = start < 0 ? [] : rows.slice(start, start + q.limit);
  const more = start >= 0 && start + q.limit < rows.length;
  const last = slice[slice.length - 1];
  const nextCursor = more && last ? b64(JSON.stringify({ k: queryKey(q), a: last.k[0], i: last.k[1], r: revision })) : null;
  const first = q.cursor === null;
  return { ok: true, items: slice.map(x => skuDto(x.r, ix)), page: { limit: q.limit, nextCursor, returned: slice.length, totalMatching: rows.length },
    quarantined: first ? ix.skuReasons.ids().map(id => ({ id, reasons: ix.skuReasons.get(id) as QuarantineReason[] })) : null,
    blankIdRows: first ? ix.blankSkuIdRows : null };
}

// ------------------------------------------------------------------ SKU list filter options (CONNECT-2 C1-04)
// The lifecycle / category choices for the list filters, from the SAME shared index (same source_revision, same quarantine)
// the list reads — never from the rows of one page. value = the stored text exactly as recorded (no invented enum, no display
// name used as an id); one option per case-folded value, which is how the list filter matches. count = rows the filter
// selects on its own. usable = the value can be sent as a filter (the list accepts at most 64 chars, no control chars).
export interface FilterOption { value: string; count: number; spellings: number; usable: boolean }
/** C0: one option per lifecycle GROUP (EOL and Phasing Out are ONE option; UNMAPPED / BLANK listed so nothing is dropped). */
export interface LifecycleGroupOption { group: LifecycleGroup; canonical: string | null; count: number; raws: { value: string; count: number }[] }
/** C0 DR05: series choices with the categories their SKUs carry (the client narrows Series by the chosen categories). */
export interface SeriesOption { seriesId: string; name: string | null; mapping: string; count: number; categories: string[] }
export interface FilterOptions { category: FilterOption[]; lifecycle: FilterOption[]; blank: { category: number; lifecycle: number }; total: number;
  lifecycleGroups: LifecycleGroupOption[]; series: SeriesOption[]; noSeries: number }
const CTRL_CHARS = /[\u0000-\u001f\u007f]/;
export function skuFilterOptions(ix: SharedIndexes): FilterOptions {
  const build = (col: 'category' | 'lifecycle'): { opts: FilterOption[]; blank: number } => {
    const by = new Map<string, { raws: Map<string, number>; count: number }>();
    let blank = 0;
    for (const r of ix.skus.values()) {
      const raw = idOf(r[col]), k = foldKey(r[col]);
      if (raw === null || k === null) { blank++; continue; }
      const e = by.get(k) ?? { raws: new Map<string, number>(), count: 0 };
      e.count++; e.raws.set(raw, (e.raws.get(raw) ?? 0) + 1); by.set(k, e);
    }
    const opts = [...by.entries()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)).map(([, e]) => {
      const value = [...e.raws.keys()].sort()[0] as string;
      return { value, count: e.count, spellings: e.raws.size, usable: value.length <= 64 && !CTRL_CHARS.test(value) };
    });
    return { opts, blank };
  };
  const c = build('category'), l = build('lifecycle');
  const lg = new Map<LifecycleGroup, Map<string, number>>(), lgCount = new Map<LifecycleGroup, number>();
  const ser = new Map<string, { count: number; cats: Set<string>; row: Row }>(); let noSeries = 0;
  for (const r of ix.skus.values()) {
    const v = lifecycleView(r['lifecycle']);
    lgCount.set(v.group, (lgCount.get(v.group) ?? 0) + 1);
    if (v.raw !== null) { const m = lg.get(v.group) ?? new Map<string, number>(); m.set(v.raw, (m.get(v.raw) ?? 0) + 1); lg.set(v.group, m); }
    const sid = idOf(r['series_id']);
    if (sid === null) { noSeries++; continue; }
    const e = ser.get(sid) ?? { count: 0, cats: new Set<string>(), row: r }; e.count++; const ck = foldKey(r['category']); if (ck !== null) e.cats.add(ck); ser.set(sid, e);
  }
  const lifecycleGroups = ALL_LIFECYCLE_GROUPS.filter(g => (lgCount.get(g) ?? 0) > 0 || (LIFECYCLE_GROUPS as readonly string[]).includes(g)).map(g => ({
    group: g, canonical: (LIFECYCLE_GROUPS as readonly string[]).includes(g) ? CANONICAL[g as (typeof LIFECYCLE_GROUPS)[number]] : null, count: lgCount.get(g) ?? 0,
    raws: [...(lg.get(g) ?? new Map<string, number>()).entries()].sort((x, y) => naturalCompare(x[0].toLowerCase(), y[0].toLowerCase())).map(([value, count]) => ({ value, count })),
  }));
  const series = [...ser.entries()].sort((x, y) => naturalCompare(x[0].toLowerCase(), y[0].toLowerCase()) || (x[0] < y[0] ? -1 : 1)).map(([sid, e]) => {
    const ref = seriesRefForSeries(sid, ix);
    return { seriesId: sid, name: ref.name, mapping: ref.mapping, count: e.count, categories: [...e.cats].sort() };
  });
  return { category: c.opts, lifecycle: l.opts, blank: { category: c.blank, lifecycle: l.blank }, total: ix.skus.size, lifecycleGroups, series, noSeries };
}
export const isGroup = isLifecycleGroup;

export type OneAnswer<T> = { state: 'FOUND'; item: T } | { state: 'QUARANTINED'; reasons: QuarantineReason[] } | { state: 'NOT_AVAILABLE' };
export function skuDetail(ix: SharedIndexes, id: string): OneAnswer<ReturnType<typeof skuDto>> {
  const r = ix.skus.get(id.trim());
  if (r) return { state: 'FOUND', item: skuDto(r, ix) };
  const why = ix.skuReasons.get(id.trim());
  return why ? { state: 'QUARANTINED', reasons: why } : { state: 'NOT_AVAILABLE' };     // master is shared: diagnostics allowed
}

export type FeatureAnswer =
  | { state: 'FOUND'; item: ReturnType<typeof featureDto> } | { state: 'NOT_SET'; seriesId: string; language: string }
  | { state: 'AMBIGUOUS'; seriesId: string; language: string } | { state: 'SERIES_NOT_AVAILABLE' } | { state: 'SERIES_QUARANTINED'; reasons: QuarantineReason[] }
  | { state: 'LANGUAGE_INVALID' };
export function featureFor(ix: SharedIndexes, seriesId: string, language: string): FeatureAnswer {
  const sid = seriesId.trim();
  const lang = canonicalLanguage(language);
  if (!lang.ok) return { state: 'LANGUAGE_INVALID' };
  if (!ix.series.has(sid)) {
    const why = ix.seriesReasons.get(sid);
    return why ? { state: 'SERIES_QUARANTINED', reasons: why } : { state: 'SERIES_NOT_AVAILABLE' };
  }
  const k = featureKey(sid, lang.value);
  if (ix.ambiguousFeatureKeys.has(k)) return { state: 'AMBIGUOUS', seriesId: sid, language: lang.value };
  const r = ix.features.get(k);
  return r ? { state: 'FOUND', item: featureDto(r, ix) } : { state: 'NOT_SET', seriesId: sid, language: lang.value };   // no fallback language
}
export type SkuFeatureAnswer = FeatureAnswer | { state: 'SKU_QUARANTINED'; reasons: QuarantineReason[] } | { state: 'SKU_NOT_AVAILABLE' } | { state: 'SERIES_NOT_ASSIGNED' };
export function skuFeature(ix: SharedIndexes, skuId: string, language: string): SkuFeatureAnswer {
  const s = skuDetail(ix, skuId);
  if (s.state === 'QUARANTINED') return { state: 'SKU_QUARANTINED', reasons: s.reasons };
  if (s.state === 'NOT_AVAILABLE') return { state: 'SKU_NOT_AVAILABLE' };
  if (s.item.series.seriesId === null) return { state: 'SERIES_NOT_ASSIGNED' };
  return featureFor(ix, s.item.series.seriesId, language);
}
export function featureLanguages(ix: SharedIndexes, seriesId: string):
  { state: 'OK'; seriesId: string; languages: { language: string; status: 'AVAILABLE' | 'AMBIGUOUS' }[] } | { state: 'SERIES_NOT_AVAILABLE' } | { state: 'SERIES_QUARANTINED'; reasons: QuarantineReason[] } {
  const sid = seriesId.trim();
  if (!ix.series.has(sid)) { const why = ix.seriesReasons.get(sid); return why ? { state: 'SERIES_QUARANTINED', reasons: why } : { state: 'SERIES_NOT_AVAILABLE' }; }
  const langs = [...(ix.languagesBySeries.get(sid) ?? [])].sort();
  return { state: 'OK', seriesId: sid, languages: langs.map(l => ({ language: l, status: ix.ambiguousFeatureKeys.has(featureKey(sid, l)) ? 'AMBIGUOUS' as const : 'AVAILABLE' as const })) };
}

// ------------------------------------------------------------------ listings (slice disabled for routes)
export function listingDto(r: Row, lix: ListingIndexes, ix: SharedIndexes) {
  const g = (c: ListCol) => gen('marketplace_skus', r, c);
  const sku = ix.skus.get(idOf(g('sku_id')) as string);
  return {
    marketplaceSkuId: idOf(g('marketplace_sku_id')) as string, marketplaceId: idOf(g('marketplace_id')) as string, skuId: idOf(g('sku_id')) as string,
    siteSku: txt(g('site_sku')), marketplaceProductId: txt(g('marketplace_product_id')), marketplaceSkuStatus: txt(g('marketplace_sku_status')),
    replenishmentModel: txt(g('replenishment_model')), fulfillmentModel: txt(g('fulfillment_model')),
    inventoryCondition: sku ? (sku['inventory_condition'] as 'NEW' | 'LIKE_NEW') : null,     // JOIN from the master
    productUrl: txt(g('product_url')), launchDate: txt(g('launch_date')), createdAt: txt(g('created_at')), updatedAt: txt(g('updated_at')),
    knownSite: lix.marketplaces.has(idOf(g('marketplace_id')) as string),
  };
}
/** Diagnostics only when EVERY raw row of the id is on a site in scope (order-independent; never last-row). */
function diagnosticVisible(lix: ListingIndexes, id: string, scope: ReadonlySet<string>): boolean {
  const rows = lix.rawListingsById.get(id) ?? [];
  return rows.length > 0 && rows.every(r => { const m = idOf(r['marketplace_id']); return m !== null && scope.has(m); });
}
export function listingOne(lix: ListingIndexes, ix: SharedIndexes, id: string, scope: ReadonlySet<string>): OneAnswer<ReturnType<typeof listingDto>> {
  const k = id.trim();
  const r = lix.listings.get(k);
  if (r) { const m = idOf(r['marketplace_id']); return m !== null && scope.has(m) ? { state: 'FOUND', item: listingDto(r, lix, ix) } : { state: 'NOT_AVAILABLE' }; }
  const why = lix.listingReasons.get(k);
  return why && diagnosticVisible(lix, k, scope) ? { state: 'QUARANTINED', reasons: why } : { state: 'NOT_AVAILABLE' };
}
export function listingList(lix: ListingIndexes, ix: SharedIndexes, scope: ReadonlySet<string>) {
  const items = [...lix.listings.entries()].filter(([, r]) => { const m = idOf(r['marketplace_id']); return m !== null && scope.has(m); })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, r]) => listingDto(r, lix, ix));
  const quarantined = lix.listingReasons.ids().filter(id => diagnosticVisible(lix, id, scope)).map(id => ({ id, reasons: lix.listingReasons.get(id) as QuarantineReason[] }));
  return { items, quarantined };
}
