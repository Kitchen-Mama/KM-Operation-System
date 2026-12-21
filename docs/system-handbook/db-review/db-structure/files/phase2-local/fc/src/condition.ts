// CANDIDATE (offline, local only) - NOT deployed, synthetic data only. P2-FC-LEGACY-NEW (agent L, round e, 2026-12-18).
// Effective condition of ONE forecast (FC) row, with provenance. Pure: no I/O, no clock, no mutation of the input.
//
// Owner authority: OD-20261218-04 = 4B LEGACY_NEW (outputs/phase2-owner-decisions-20261218/DECISIONS.md; doc 22 D-U17).
//   A normally read FC row whose condition is blank and which has no trusted listing binding counts as NEW, with the
//   traceable compatibility marker LEGACY_BLANK_FC_DEFAULT. The raw blank and the source row / snapshot ids are kept as
//   read; nothing is written back and no listing binding is invented.
// Kept unchanged (not decided here): RC-5 (06 l.242; 22 §0.13 l.509-516) for a trusted Listing blank (= NEW, its own
//   marker RC5_LISTING_BLANK_DEFAULT) and warehouse purpose; factories never serve Like New (stock_source.ts, not here);
//   REVIEW_REQUIRED rows stay excluded (Live: 53_:167, 56_:133, 61_:4021, 90_:10842, 90_:12538, 13_:461, 42_:1961).
//
// Blank (the compatibility set, GS trace in ROUND/L/GS-TRACE.md): a PRESENT cell whose value is NULL, '' or
//   whitespace-only (ECMAScript String.prototype.trim set; the GS recoWsStr_/str helpers 42_:54, 90_:10711/12443 trim
//   first, then `|| 'NEW'`). NOT blank: an absent column, a missing / failed / untrusted source -> UNKNOWN, refused.
// Explicit values: trimmed and upper-cased (GS 13_:461, 42_:1962-1966, 90_:10842), exactly NEW or LIKE_NEW; anything
//   else is INVALID (never guessed, never defaulted). Explicit LIKE_NEW is never turned into NEW.
// 4B decides only the condition. planningEligibility() keeps company / site / SKU / year / quantity / unique-key /
//   source checks separate, so a 4B NEW row is not automatically plannable.

export const FC_CONDITION_RULE_VERSION = 'FC_CONDITION_4B_V1';
/** compatibility marker of the Owner 4B default (OD-20261218-04) */
export const LEGACY_BLANK_FC_DEFAULT = 'LEGACY_BLANK_FC_DEFAULT';
/** RC-5's existing blank default of a trusted Listing row (unchanged; NOT 4B) */
export const RC5_LISTING_BLANK_DEFAULT = 'RC5_LISTING_BLANK_DEFAULT';

export type Condition = 'NEW' | 'LIKE_NEW';
export type DefaultMarker = typeof LEGACY_BLANK_FC_DEFAULT | typeof RC5_LISTING_BLANK_DEFAULT;
/** The ONLY two defaults that exist. Static test: no other path yields a condition that was not read. */
export const CONDITION_DEFAULTS: Readonly<Record<DefaultMarker, Condition>> = Object.freeze({
  LEGACY_BLANK_FC_DEFAULT: 'NEW',
  RC5_LISTING_BLANK_DEFAULT: 'NEW'
});

export type SourceReadStatus = 'OK' | 'MISSING' | 'FAILED' | 'UNTRUSTED';
/** One cell as read: the column may be absent from the header (ABSENT), or present with a text value or NULL. */
export type Cell = { readonly kind: 'ABSENT' } | { readonly kind: 'VALUE'; readonly raw: string | null };

export interface FcRowInput {
  readonly fc_source_status: SourceReadStatus;
  readonly fc_snapshot_id: string | null;
  readonly source_row_id: string;
  readonly year: Cell;
  readonly company: Cell;
  readonly country: Cell;
  readonly marketplace: Cell;
  readonly sku: Cell;
  readonly qty: Cell;
  readonly inventory_condition: Cell;
  readonly forecast_binding_status: Cell;
  readonly marketplace_sku_id: Cell;
}
export interface ListingFact {
  readonly source_row_id: string;
  readonly marketplace_sku_id: string;
  readonly company: string;
  readonly country: string;
  readonly marketplace: string;
  readonly sku: string;
  readonly raw_inventory_condition: string | null;
}
export interface ListingView {
  /** OK only for a trusted read (the caller's digest / row-count check passed) */
  readonly status: SourceReadStatus;
  readonly snapshot_id: string | null;
  readonly by_id: ReadonlyMap<string, ListingFact>;
}

export type ConditionStatus = 'RESOLVED' | 'EXCLUDED' | 'UNKNOWN' | 'INVALID';
export type ConditionBasis = 'FC_EXPLICIT' | 'TRUSTED_LISTING' | 'LEGACY_BLANK_FC_DEFAULT';
export interface ConditionDecision {
  readonly rule_version: string;
  readonly status: ConditionStatus;
  /** set only when status = RESOLVED */
  readonly effective_condition: Condition | null;
  readonly basis: ConditionBasis | null;
  /** LEGACY_BLANK_FC_DEFAULT exactly when 4B supplied the condition */
  readonly compat_marker: typeof LEGACY_BLANK_FC_DEFAULT | null;
  /** RC5_LISTING_BLANK_DEFAULT when a trusted bound listing was blank (RC-5, not 4B) */
  readonly listing_marker: typeof RC5_LISTING_BLANK_DEFAULT | null;
  /** refusal / exclusion reason; null when RESOLVED */
  readonly reason: string | null;
  /** the FC condition cell exactly as read (never trimmed, never back-filled) */
  readonly raw_inventory_condition: Cell;
  readonly fc_snapshot_id: string | null;
  readonly fc_source_row_id: string;
  readonly listing_snapshot_id: string | null;
  readonly listing_source_row_id: string | null;
}

/** blank = NULL, '' or whitespace-only. A string is never trimmed in place. */
export function isBlankText(v: string | null): boolean { return v === null || v.trim() === ''; }
function cellText(c: Cell): string | null { return c.kind === 'VALUE' ? c.raw : null; }
function cellBlank(c: Cell): boolean { return c.kind === 'ABSENT' || isBlankText(c.raw); }
function cellTrim(c: Cell): string { const v = cellText(c); return v === null ? '' : v.trim(); }

/** explicit FC condition text -> NEW / LIKE_NEW, or null (INVALID). Caller has already excluded blank. */
export function parseExplicitFcCondition(raw: string): Condition | null {
  const t = raw.trim().toUpperCase();
  if (t === 'NEW') return 'NEW';
  if (t === 'LIKE_NEW') return 'LIKE_NEW';
  return null;
}
/** RC-5 Listing condition, exactly as ship/src/stock_source.ts resolveLine l.208-209 (trimmed, case-sensitive). */
function parseListingCondition(raw: string | null): { readonly c: Condition; readonly marker: typeof RC5_LISTING_BLANK_DEFAULT | null } | null {
  if (isBlankText(raw)) return { c: CONDITION_DEFAULTS[RC5_LISTING_BLANK_DEFAULT], marker: RC5_LISTING_BLANK_DEFAULT };
  const t = (raw ?? '').trim();
  if (t === 'NEW' || t === 'LIKE_NEW') return { c: t, marker: null };
  return null;
}

type BindingState = 'NONE' | 'BOUND' | 'REVIEW' | 'UNRECOGNIZED';
/** forecast_binding_status vocabulary found in the allowed GS: BOUND (04_:633,975,1001), REVIEW_REQUIRED (read only). */
function bindingState(c: Cell): BindingState {
  if (cellBlank(c)) return 'NONE';
  const t = cellTrim(c).toUpperCase();
  if (t === 'BOUND') return 'BOUND';
  if (t === 'REVIEW_REQUIRED') return 'REVIEW';
  return 'UNRECOGNIZED';
}

/** Effective condition of one FC row (4B for blank + unbound; trusted listing / RC-5 for a bound row). */
export function resolveFcCondition(row: FcRowInput, listing: ListingView): ConditionDecision {
  let listingSnapshot: string | null = null, listingRow: string | null = null;
  const out = (status: ConditionStatus, reason: string | null, eff: Condition | null, basis: ConditionBasis | null,
    compat: typeof LEGACY_BLANK_FC_DEFAULT | null, lmark: typeof RC5_LISTING_BLANK_DEFAULT | null): ConditionDecision => Object.freeze({
    rule_version: FC_CONDITION_RULE_VERSION, status, effective_condition: eff, basis, compat_marker: compat, listing_marker: lmark, reason,
    raw_inventory_condition: row.inventory_condition, fc_snapshot_id: row.fc_snapshot_id, fc_source_row_id: row.source_row_id,
    listing_snapshot_id: listingSnapshot, listing_source_row_id: listingRow
  });
  const unknown = (reason: string): ConditionDecision => out('UNKNOWN', reason, null, null, null, null);
  const invalid = (reason: string): ConditionDecision => out('INVALID', reason, null, null, null, null);

  // 1. the FC source itself: only a trusted, normal read can carry a blank
  if (row.fc_source_status !== 'OK' || row.fc_snapshot_id === null) return unknown('FC_SOURCE_' + (row.fc_source_status === 'OK' ? 'MISSING' : row.fc_source_status));
  // 2. absent columns are UNKNOWN, never blank
  if (row.inventory_condition.kind === 'ABSENT') return unknown('FC_CONDITION_COLUMN_MISSING');
  if (row.forecast_binding_status.kind === 'ABSENT') return unknown('FC_BINDING_STATUS_COLUMN_MISSING');
  if (row.marketplace_sku_id.kind === 'ABSENT') return unknown('FC_BINDING_COLUMN_MISSING');
  // 3. an existing REVIEW_REQUIRED stays excluded (4B never clears it)
  const bs = bindingState(row.forecast_binding_status);
  if (bs === 'REVIEW') return out('EXCLUDED', 'FC_REVIEW_REQUIRED', null, null, null, null);
  if (bs === 'UNRECOGNIZED') return unknown('FC_BINDING_STATUS_UNRECOGNIZED');

  const fcRaw = row.inventory_condition.raw;
  const fcBlank = isBlankText(fcRaw);
  const fcExplicit = fcBlank ? null : parseExplicitFcCondition(fcRaw ?? '');
  if (!fcBlank && fcExplicit === null) return invalid('FC_CONDITION_INVALID');

  // 4. bound row: the trusted listing decides (RC-5), never 4B
  if (!cellBlank(row.marketplace_sku_id)) {
    if (listing.status !== 'OK' || listing.snapshot_id === null) return unknown('LISTING_SOURCE_' + (listing.status === 'OK' ? 'MISSING' : listing.status));
    listingSnapshot = listing.snapshot_id;
    const l = listing.by_id.get(cellTrim(row.marketplace_sku_id));
    if (!l) return unknown('FC_LISTING_BINDING_UNRESOLVED');
    listingRow = l.source_row_id;
    if (l.company.trim() !== cellTrim(row.company) || l.country.trim() !== cellTrim(row.country) ||
        l.marketplace.trim() !== cellTrim(row.marketplace) || l.sku.trim() !== cellTrim(row.sku)) return invalid('FC_LISTING_SCOPE_MISMATCH');
    const lc = parseListingCondition(l.raw_inventory_condition);
    if (lc === null) return invalid('LISTING_CONDITION_INVALID');
    if (fcExplicit !== null && fcExplicit !== lc.c) return invalid('FC_LISTING_CONDITION_MISMATCH');
    return out('RESOLVED', null, lc.c, 'TRUSTED_LISTING', null, lc.marker);
  }
  if (bs === 'BOUND') return unknown('FC_BINDING_INCONSISTENT');

  // 5. unbound row
  if (fcExplicit !== null) return out('RESOLVED', null, fcExplicit, 'FC_EXPLICIT', null, null);
  return out('RESOLVED', null, CONDITION_DEFAULTS[LEGACY_BLANK_FC_DEFAULT], 'LEGACY_BLANK_FC_DEFAULT', LEGACY_BLANK_FC_DEFAULT, null);   // 4B
}

// ------------------------------------------------------------------------------------------------ separate eligibility
export interface PlanningContext {
  /** synthetic authority sets supplied by the caller (formal company / site ownership is not approved) */
  readonly companies: ReadonlySet<string>;
  /** company|country|marketplace */
  readonly sites: ReadonlySet<string>;
  readonly skus: ReadonlySet<string>;
}
export interface RowPlanning {
  readonly source_row_id: string;
  readonly condition: ConditionDecision;
  /** true only when every check passed; the condition alone never makes a row plannable */
  readonly plannable: boolean;
  readonly reasons: ReadonlyArray<string>;
  /** unique key used for the duplicate check, or null when its parts are missing */
  readonly unique_key: string | null;
}
const YEAR_RE = /^[0-9]{4}$/;
const QTY_RE = /^[0-9]{1,15}(\.[0-9]{1,6})?$/;

function rowChecks(row: FcRowInput, ctx: PlanningContext, cond: ConditionDecision): string[] {
  const r: string[] = [];
  if (cond.status !== 'RESOLVED') r.push('CONDITION_' + cond.status + ':' + (cond.reason ?? ''));
  else if (cond.effective_condition === 'LIKE_NEW') r.push('LIKE_NEW_NOT_PLANNED');   // RC-5: Like New is not a planning receiver
  if (row.fc_source_status !== 'OK') return r;   // nothing else of an unknown source is trusted
  const company = cellTrim(row.company), country = cellTrim(row.country), mkt = cellTrim(row.marketplace), sku = cellTrim(row.sku);
  if (cellBlank(row.company)) r.push('FC_COMPANY_MISSING'); else if (!ctx.companies.has(company)) r.push('FC_COMPANY_UNKNOWN');
  if (cellBlank(row.country) || cellBlank(row.marketplace)) r.push('FC_SITE_MISSING'); else if (!ctx.sites.has(company + '|' + country + '|' + mkt)) r.push('FC_SITE_UNKNOWN');
  if (cellBlank(row.sku)) r.push('FC_SKU_MISSING'); else if (!ctx.skus.has(sku)) r.push('FC_SKU_UNKNOWN');
  if (!YEAR_RE.test(cellTrim(row.year))) r.push('FC_YEAR_INVALID');
  if (cellBlank(row.qty)) r.push('FC_QTY_MISSING'); else if (!QTY_RE.test(cellTrim(row.qty))) r.push('FC_QTY_INVALID');
  return r;
}
function uniqueKey(row: FcRowInput, cond: ConditionDecision): string | null {
  if (row.fc_source_status !== 'OK' || !YEAR_RE.test(cellTrim(row.year))) return null;
  if (cond.basis === 'TRUSTED_LISTING') return JSON.stringify(['LISTING', cellTrim(row.year), cellTrim(row.marketplace_sku_id)]);
  if (cellBlank(row.company) || cellBlank(row.country) || cellBlank(row.marketplace) || cellBlank(row.sku)) return null;
  return JSON.stringify(['UNBOUND', cellTrim(row.year), cellTrim(row.company), cellTrim(row.country), cellTrim(row.marketplace), cellTrim(row.sku)]);
}

/** Condition + every other check for a snapshot of FC rows. Duplicate unique keys make every row of that key ineligible. */
export function planningEligibility(rows: ReadonlyArray<FcRowInput>, listing: ListingView, ctx: PlanningContext): ReadonlyArray<RowPlanning> {
  const pre = rows.map((row) => { const condition = resolveFcCondition(row, listing); return { row, condition, reasons: rowChecks(row, ctx, condition), key: uniqueKey(row, condition) }; });
  const count = new Map<string, number>();
  for (const p of pre) if (p.key !== null) count.set(p.key, (count.get(p.key) ?? 0) + 1);
  return Object.freeze(pre.map((p) => {
    const reasons = p.reasons.slice();
    if (p.key !== null && (count.get(p.key) ?? 0) > 1) reasons.push('FC_DUPLICATE_KEY');
    return Object.freeze({ source_row_id: p.row.source_row_id, condition: p.condition, plannable: reasons.length === 0, reasons: Object.freeze(reasons), unique_key: p.key });
  }));
}
