// SKU integrity — the ONE rule set used by BOTH the memory source and the Supabase source (they hand the same raw
// snapshot shape to buildShared / buildListings). Ported from SKU R3 (outputs/sku-foundation-v1-candidate-r3/ts/src/
// integrity.ts) without loosening, plus the AUTH-DEV-SOURCE-2 fixes:
//   ADS1-02a  every primary key is checked on the RAW rows first; a duplicate id is never "last row wins".
//   ADS1-02b  business keys are checked on the RAW rows (all rows that carry an id), BEFORE any parent / FK filter, so
//             a collision is recorded even when the other colliding row is later quarantined for another reason.
//   ADS1-02c  listings carry TWO business keys: (marketplace_id, folded site_sku) AND (marketplace_id, sku_id).
//             Same SKU twice on one site (any site_sku) and two SKUs on one site_sku are both collisions.
//   ADS1-01   Series display name authority is sku_details.series (Owner). product_series (series_id, series) is the
//             controlled mapping: it is still the FK parent (unknown / duplicate / blank / colliding parent quarantines
//             the child, as decided), but its name NEVER overrides a SKU's own series text. A same-id disagreement is
//             reported as mapping CONFLICT and no name is chosen for the series (see seriesNameFor).
// Every decision is a function of the SET of rows: reordering the input never changes any answer.
import { canonicalLanguage } from './language.ts';

export type Row = Readonly<Record<string, unknown>>;
export interface SharedSnapshot { sku_details: readonly Row[]; product_series: readonly Row[]; product_features: readonly Row[] }
export interface ListingSnapshot { company_legal_entities: readonly Row[]; marketplaces: readonly Row[]; marketplace_skus: readonly Row[] }

export type QuarantineReason =
  | 'ID_BLANK' | 'ID_DUPLICATE'
  | 'COMPANY_REF_BLANK' | 'COMPANY_REF_UNKNOWN' | 'COMPANY_REF_AMBIGUOUS'
  | 'SITE_KEY_FIELD_BLANK' | 'SITE_KEY_COLLISION'
  | 'MARKETPLACE_REF_BLANK' | 'MARKETPLACE_REF_UNKNOWN' | 'MARKETPLACE_REF_QUARANTINED'
  | 'SKU_REF_BLANK' | 'SKU_REF_UNKNOWN' | 'SKU_REF_QUARANTINED'
  | 'CONDITION_BLANK' | 'CONDITION_UNKNOWN' | 'CONDITION_TYPE_INVALID'
  | 'LISTING_KEY_FIELD_BLANK' | 'LISTING_KEY_COLLISION' | 'LISTING_SKU_COLLISION'
  | 'SKU_CODE_BLANK' | 'SKU_CODE_COLLISION'
  | 'SERIES_NAME_BLANK' | 'SERIES_NAME_COLLISION'
  | 'SERIES_REF_BLANK' | 'SERIES_REF_UNKNOWN' | 'SERIES_REF_QUARANTINED'
  | 'LANGUAGE_MISSING' | 'LANGUAGE_INVALID' | 'FEATURE_KEY_COLLISION';

/** Identity text rule: a string, trimmed; blank or non-string -> null. */
export function idOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t;
}
/** Business-key text rule: trim + case-fold. Two spellings that fold together are a COLLISION, never a merge. */
export function foldKey(v: unknown): string | null { const t = idOf(v); return t === null ? null : t.toLowerCase(); }

export type ConditionResult = { ok: true; value: 'NEW' | 'LIKE_NEW' } | { ok: false; reason: 'CONDITION_BLANK' | 'CONDITION_UNKNOWN' | 'CONDITION_TYPE_INVALID' };
/** Owner: sku_details.inventory_condition, exactly NEW | LIKE_NEW. Never defaulted, never read from the SKU code. */
export function conditionCheck(v: unknown): ConditionResult {
  if (v === null || v === undefined) return { ok: false, reason: 'CONDITION_BLANK' };
  if (typeof v !== 'string') return { ok: false, reason: 'CONDITION_TYPE_INVALID' };
  if (v.trim() === '') return { ok: false, reason: 'CONDITION_BLANK' };
  if (v === 'NEW' || v === 'LIKE_NEW') return { ok: true, value: v };
  return { ok: false, reason: 'CONDITION_UNKNOWN' };
}

export class Reasons {
  private m = new Map<string, Set<QuarantineReason>>();
  add(id: string, r: QuarantineReason): void { let s = this.m.get(id); if (!s) { s = new Set(); this.m.set(id, s); } s.add(r); }
  has(id: string): boolean { return this.m.has(id); }
  get(id: string): QuarantineReason[] | null { const s = this.m.get(id); return s ? [...s].sort() : null; }
  ids(): string[] { return [...this.m.keys()].sort(); }
}

/** Group RAW rows by trimmed id. Returns the unique ones; every id seen twice or more gets ID_DUPLICATE. */
function rawById(rows: readonly Row[], col: string, q: Reasons): { byId: Map<string, Row[]>; unique: Map<string, Row>; blank: number } {
  const byId = new Map<string, Row[]>(); let blank = 0;
  for (const r of rows) {
    const id = idOf(r[col]);
    if (id === null) { blank++; continue; }
    const l = byId.get(id); if (l) l.push(r); else byId.set(id, [r]);
  }
  const unique = new Map<string, Row>();
  for (const [id, l] of byId) { if (l.length === 1) unique.set(id, l[0] as Row); else q.add(id, 'ID_DUPLICATE'); }
  return { byId, unique, blank };
}

/** Business key over RAW rows (every row with an id, duplicates included). Groups of >= 2 rows: every id gets `coll`. */
function rawKeyCollisions(byId: Map<string, Row[]>, keyf: (r: Row) => string | null, blankReason: QuarantineReason | null,
  coll: QuarantineReason, q: Reasons): void {
  const groups = new Map<string, Set<string>>(); const count = new Map<string, number>();
  for (const [id, rows] of byId) for (const r of rows) {
    const k = keyf(r);
    if (k === null) { if (blankReason) q.add(id, blankReason); continue; }
    let s = groups.get(k); if (!s) { s = new Set(); groups.set(k, s); } s.add(id);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  for (const [k, ids] of groups) if ((count.get(k) ?? 0) > 1) for (const id of ids) q.add(id, coll);
}

export interface SharedIndexes {
  skus: Map<string, Row>;                                   // served SKUs only
  skuReasons: Reasons;
  blankSkuIdRows: number;
  rawSkuIds: Set<string>;
  series: Map<string, Row>;                                  // valid mapping rows (FK parent)
  seriesReasons: Reasons;
  rawSeriesIds: Set<string>;
  /** series_id -> every distinct trimmed sku_details.series text on RAW rows carrying that id (the name authority) */
  skuSeriesTexts: Map<string, Set<string>>;
  features: Map<string, Row>;                                // key series_id \0 language, unique only
  ambiguousFeatureKeys: Set<string>;
  featureReasons: Reasons;
  languagesBySeries: Map<string, Set<string>>;               // canonical languages that have >= 1 valid-key row
}
export const featureKey = (sid: string, lang: string): string => sid + '\u0000' + lang;

export function buildShared(s: SharedSnapshot): SharedIndexes {
  // product_series — controlled mapping AND FK parent. PK; name required; name unique across ids (as decided in R3).
  const seriesReasons = new Reasons();
  const ps = rawById(s.product_series, 'series_id', seriesReasons);
  rawKeyCollisions(ps.byId, r => foldKey(r['series']), 'SERIES_NAME_BLANK', 'SERIES_NAME_COLLISION', seriesReasons);
  const series = new Map<string, Row>();
  for (const [id, r] of ps.unique) if (!seriesReasons.has(id)) series.set(id, r);
  const rawSeriesIds = new Set(ps.byId.keys());
  const seriesRef = (sid: string): QuarantineReason | null =>
    series.has(sid) ? null : rawSeriesIds.has(sid) ? 'SERIES_REF_QUARANTINED' : 'SERIES_REF_UNKNOWN';

  // sku_details — PK on raw rows; sku code collisions on raw rows; then Series FK + condition on every candidate.
  const skuReasons = new Reasons();
  const sk = rawById(s.sku_details, 'sku_id', skuReasons);
  rawKeyCollisions(sk.byId, r => foldKey(r['sku']), 'SKU_CODE_BLANK', 'SKU_CODE_COLLISION', skuReasons);
  for (const [id, rows] of sk.byId) for (const r of rows) {
    const sid = idOf(r['series_id']);
    const why = sid === null ? null : seriesRef(sid);                 // blank series_id: SERIES_NOT_ASSIGNED (read-compatible)
    if (why !== null) skuReasons.add(id, why);
    const cc = conditionCheck(r['inventory_condition']);
    if (!cc.ok) skuReasons.add(id, cc.reason);
  }
  const skus = new Map<string, Row>();
  for (const [id, r] of sk.unique) if (!skuReasons.has(id)) skus.set(id, r);

  const skuSeriesTexts = new Map<string, Set<string>>();
  for (const r of s.sku_details) {
    const sid = idOf(r['series_id']), t = idOf(r['series']);
    if (sid === null || t === null) continue;
    let set = skuSeriesTexts.get(sid); if (!set) { set = new Set(); skuSeriesTexts.set(sid, set); } set.add(t);
  }

  // product_features — PK on raw rows; (series_id, canonical language) collision on raw rows; Series FK; language.
  const featureReasons = new Reasons();
  const pf = rawById(s.product_features, 'feature_id', featureReasons);
  const keyOf = (r: Row): string | null => {
    const sid = idOf(r['series_id']); const l = canonicalLanguage(r['language']);
    return sid === null || !l.ok ? null : featureKey(sid, l.value);
  };
  const keyCount = new Map<string, number>();
  for (const rows of pf.byId.values()) for (const r of rows) { const k = keyOf(r); if (k !== null) keyCount.set(k, (keyCount.get(k) ?? 0) + 1); }
  const ambiguousFeatureKeys = new Set<string>();
  for (const [k, n] of keyCount) if (n > 1) ambiguousFeatureKeys.add(k);
  const languagesBySeries = new Map<string, Set<string>>();
  for (const [id, rows] of pf.byId) for (const r of rows) {
    const sid = idOf(r['series_id']);
    if (sid === null) { featureReasons.add(id, 'SERIES_REF_BLANK'); continue; }
    const why = seriesRef(sid); if (why !== null) featureReasons.add(id, why);
    const l = canonicalLanguage(r['language']);
    if (!l.ok) { featureReasons.add(id, l.reason); continue; }
    const k = featureKey(sid, l.value);
    if (ambiguousFeatureKeys.has(k)) featureReasons.add(id, 'FEATURE_KEY_COLLISION');
    if (why === null) { let set = languagesBySeries.get(sid); if (!set) { set = new Set(); languagesBySeries.set(sid, set); } set.add(l.value); }
  }
  const features = new Map<string, Row>();
  for (const [id, r] of pf.unique) { if (featureReasons.has(id)) continue; const k = keyOf(r); if (k !== null) features.set(k, r); }

  return { skus, skuReasons, blankSkuIdRows: sk.blank, rawSkuIds: new Set(sk.byId.keys()), series, seriesReasons, rawSeriesIds,
    skuSeriesTexts, features, ambiguousFeatureKeys, featureReasons, languagesBySeries };
}

/**
 * Series display name (ADS1-01). Authority = sku_details.series. product_series.series is only the mapping and is
 * compared, never substituted.
 *   mapping 'NONE'             no series_id
 *   mapping 'SKU_NAME_BLANK'   series_id set, this SKU's series text blank -> name null (registry does not fill it)
 *   mapping 'CONFLICT'         for this series_id, the SKU texts and/or the mapping text are not all identical
 *   mapping 'MATCH'            every SKU text and the mapping text are identical
 * forSku: the SKU's own text is ALWAYS its name (conflict is reported, not resolved).
 * forSeries (Handbook, no SKU context): a name only when the status is MATCH; otherwise null — never "first row".
 */
export type SeriesMapping = 'NONE' | 'SKU_NAME_BLANK' | 'CONFLICT' | 'MATCH' | 'NO_SKU_NAME';
export interface SeriesRef { seriesId: string | null; name: string | null; nameSource: 'sku_details' | 'none'; mapping: SeriesMapping }

function mappingStatus(sid: string, ix: SharedIndexes): 'CONFLICT' | 'MATCH' | 'NO_SKU_NAME' {
  const texts = ix.skuSeriesTexts.get(sid) ?? new Set<string>();
  const reg = ix.series.get(sid); const regName = reg ? idOf(reg['series']) : null;
  if (texts.size === 0) return 'NO_SKU_NAME';
  if (texts.size > 1) return 'CONFLICT';
  return regName !== null && texts.has(regName) ? 'MATCH' : 'CONFLICT';
}
export function seriesRefForSku(row: Row, ix: SharedIndexes): SeriesRef {
  const sid = idOf(row['series_id']);
  if (sid === null) return { seriesId: null, name: null, nameSource: 'none', mapping: 'NONE' };
  const own = idOf(row['series']);
  if (own === null) return { seriesId: sid, name: null, nameSource: 'none', mapping: 'SKU_NAME_BLANK' };
  const st = mappingStatus(sid, ix);
  return { seriesId: sid, name: own, nameSource: 'sku_details', mapping: st === 'NO_SKU_NAME' ? 'CONFLICT' : st };
}
export function seriesRefForSeries(sid: string, ix: SharedIndexes): SeriesRef {
  const st = mappingStatus(sid, ix);
  if (st !== 'MATCH') return { seriesId: sid, name: null, nameSource: 'none', mapping: st };
  const only = [...(ix.skuSeriesTexts.get(sid) ?? [])][0] ?? null;
  return { seriesId: sid, name: only, nameSource: 'sku_details', mapping: 'MATCH' };
}

// ---------------------------------------------------------------- listings (slice DISABLED for routes; kept tested)
export interface ListingIndexes {
  listings: Map<string, Row>;
  listingReasons: Reasons;
  rawListingsById: Map<string, Row[]>;
  marketplaces: Map<string, Row>;
  companies: Map<string, Row>;
}
export function buildListings(shared: SharedIndexes, s: ListingSnapshot): ListingIndexes {
  const cq = new Reasons();
  const co = rawById(s.company_legal_entities, 'company_legal_entity_id', cq);
  const mq = new Reasons();
  const mk = rawById(s.marketplaces, 'marketplace_id', mq);
  rawKeyCollisions(mk.byId, r => {
    const c = idOf(r['company_legal_entity_id']), k = foldKey(r['country']), m = foldKey(r['marketplace']);
    return c === null || k === null || m === null ? null : [c, k, m].join('\u0000');
  }, 'SITE_KEY_FIELD_BLANK', 'SITE_KEY_COLLISION', mq);
  for (const [id, rows] of mk.byId) for (const r of rows) {
    const cid = idOf(r['company_legal_entity_id']);
    if (cid === null) mq.add(id, 'COMPANY_REF_BLANK');
    else if (cq.has(cid)) mq.add(id, 'COMPANY_REF_AMBIGUOUS');
    else if (!co.unique.has(cid)) mq.add(id, 'COMPANY_REF_UNKNOWN');
  }
  const marketplaces = new Map<string, Row>();
  for (const [id, r] of mk.unique) if (!mq.has(id)) marketplaces.set(id, r);

  const lq = new Reasons();
  const ls = rawById(s.marketplace_skus, 'marketplace_sku_id', lq);
  // ADS1-02b/c: both business keys on RAW rows, before any FK filter.
  rawKeyCollisions(ls.byId, r => { const m = idOf(r['marketplace_id']), x = foldKey(r['site_sku']); return m === null || x === null ? null : m + '\u0000' + x; },
    'LISTING_KEY_FIELD_BLANK', 'LISTING_KEY_COLLISION', lq);
  rawKeyCollisions(ls.byId, r => { const m = idOf(r['marketplace_id']), k = idOf(r['sku_id']); return m === null || k === null ? null : m + '\u0000' + k; },
    null, 'LISTING_SKU_COLLISION', lq);
  const rawMkt = new Set(mk.byId.keys());
  for (const [id, rows] of ls.byId) for (const r of rows) {
    const mid = idOf(r['marketplace_id']), sid = idOf(r['sku_id']);
    if (mid === null) lq.add(id, 'MARKETPLACE_REF_BLANK');
    else if (!marketplaces.has(mid)) lq.add(id, rawMkt.has(mid) ? 'MARKETPLACE_REF_QUARANTINED' : 'MARKETPLACE_REF_UNKNOWN');
    if (sid === null) lq.add(id, 'SKU_REF_BLANK');
    else if (!shared.skus.has(sid)) lq.add(id, shared.rawSkuIds.has(sid) ? 'SKU_REF_QUARANTINED' : 'SKU_REF_UNKNOWN');
  }
  const listings = new Map<string, Row>();
  for (const [id, r] of ls.unique) if (!lq.has(id)) listings.set(id, r);
  return { listings, listingReasons: lq, rawListingsById: ls.byId, marketplaces, companies: co.unique };
}
