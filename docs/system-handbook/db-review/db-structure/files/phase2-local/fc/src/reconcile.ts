// CANDIDATE (offline, local only) - NOT deployed, NOT wired into any planner, synthetic data only.
// P2-FC-QTY-RECONCILE (agent C, round f, 2026-12-18). Pure: no I/O, no clock, no mutation of the input.
//
// FC quantity reconciliation for plannable FC rows: lineage / collision report plus a NON-WRITING promotion contract.
//   - Owner 4B (OD-20261218-04, doc 22 D-U17) is unchanged: the effective condition of every row comes from
//     condition.ts resolveFcCondition() and planningEligibility(); this module never re-derives or overrides it.
//   - An ambiguous collision pauses ONLY the quantity promotion of its demand key (PAUSED_QUANTITY). It never marks a
//     row REVIEW_REQUIRED, never deletes / merges / re-binds a row, never invents a listing binding, and never chooses
//     between the candidate quantities (no max, no min, no sum, no first/last) for an ambiguous key.
//   - Raw rows are returned by reference, exactly as read.
//
// Demand key: year, company, country, marketplace, sku, effective condition (all trimmed, as in condition.ts).
//
// Lineage fields used, and only these (FC header of the pinned GS, dc5d7afd, 04_marketplace_forecast_import.gs:287 and
// the import's required header 04_:901-903): forecast_id, marketplace_sku_id, site_sku, forecast_binding_status,
// inventory_condition, source, forecast_status, created_at, updated_at. Plus two Server read facts that are not FC
// columns: the FC snapshot id / source row id (condition.ts) and the caller's trusted snapshot sequence.
//   - forecast_id is the identity of one logical forecast: an update "preserve[s] forecast_id" (04_:749, 04_:988) and
//     "forecast quantities and forecast_id never move" on a listing edit (04_:707).
//   - updated_at is a DATE (yyyy-MM-dd, 04_:958); two edits on one day cannot be ordered by it.
//   - Bound listing + year is the only import write key (04_:931, 04_:938, 04_:949); a second row on the same key makes
//     the import refuse with FORECAST_DUPLICATE_LISTING_YEAR (04_:933, 04_:950).
//   - A legacy UNBOUND New row that matches exactly one New listing on company/country/marketplace/sku takes THAT
//     listing's write key in memory (04_:944-946). With a bound row on the same listing + year the import refuses (04_:950).
//   - There is NO predecessor / supersedes column in the FC header: nothing links a replacement row to the row it replaces.
//
// Collision classes (each finding cites the rule it applies; see ROUND/C/DESIGN.md):
//   SAME_SOURCE_DUPLICATE  the same source row (snapshot + source_row_id), or the same forecast_id version (same
//                          updated_at, same quantity) seen in two snapshots: counted ONCE.
//   REVISION_REPLACEMENT   the same forecast_id in two snapshots whose caller sequence and updated_at both strictly
//                          increase together: the later version replaces the earlier one.
//   GENUINELY_ADDITIVE     two rows each bound (TRUSTED_LISTING) to a DIFFERENT listing id, with different forecast_ids:
//                          separate import write keys (04_:931, 04_:949), so separate demand.
//   UNIQUE_EQUAL_PAIR      Owner FC-A (round g, 2026-12-18T11:49:55Z, phase2-ship-closure-review-20261218/OWNER-DECISIONS.md):
//                          on one demand key (year / company / site / SKU / NEW) exactly ONE legacy unbound row and
//                          exactly ONE row marked BOUND to a trusted New listing, that listing being the ONLY New listing
//                          the unbound row matches (04_:944-946), both from one FC snapshot, with EXACTLY equal decimal
//                          quantities: ONE demand. 100 + 100 -> 100 (100 and 100.000 are equal; raw text is kept). Rule
//                          name FC_A_UNIQUE_EQUAL_PAIR. Source rows are never deleted, merged or re-bound.
//   INSUFFICIENT_EVIDENCE  anything else, e.g. an unbound + bound pair with different quantities (100 + 80), more than
//                          one unbound / bound row, a non-unique listing match, or rows from different snapshots.
//
// FC-A is NOT a licence to de-duplicate two different listings, and it is not applied to any other demand granularity.

import { planningEligibility, isBlankText } from './condition.ts';
import type { Cell, FcRowInput, ListingView, PlanningContext, RowPlanning, Condition } from './condition.ts';

export const FC_RECONCILE_RULE_VERSION = 'FC_QTY_RECONCILE_V2_FC_A';
/** Owner FC-A rule name: one legacy unbound row + one BOUND New row on its unique New listing, equal qty = one demand */
export const FC_A_UNIQUE_EQUAL_PAIR = 'FC_A_UNIQUE_EQUAL_PAIR';
export const FC_A_AUTHORITY = 'Owner FC-A, 2026-12-18T11:49:55Z (phase2-ship-closure-review-20261218/OWNER-DECISIONS.md)';

/** FC lineage columns as read (Cell = ABSENT or the raw text / NULL). Never trimmed in place, never back-filled. */
export interface FcLineage {
  readonly forecast_id: Cell;
  readonly site_sku: Cell;
  readonly source: Cell;
  readonly forecast_status: Cell;
  readonly created_at: Cell;
  readonly updated_at: Cell;
}
export interface ReconcileRowInput extends FcRowInput {
  readonly lineage: FcLineage;
}
export interface ReconcileContext extends PlanningContext {
  /** trusted read order of FC snapshots (Server read fact, larger = later). A snapshot not in the map has no order. */
  readonly snapshot_seq: ReadonlyMap<string, number>;
}

export type CollisionClass = 'SAME_SOURCE_DUPLICATE' | 'REVISION_REPLACEMENT' | 'GENUINELY_ADDITIVE' | 'UNIQUE_EQUAL_PAIR' | 'INSUFFICIENT_EVIDENCE';
export type PromotionStatus = 'PROMOTABLE' | 'PAUSED_QUANTITY';
/** how promotable_qty was formed: an exact sum of proven-separate rows, or the one equal quantity of an FC-A pair */
export type QuantityRule = 'SUM_PROVEN_SEPARATE' | typeof FC_A_UNIQUE_EQUAL_PAIR;

/** evidence of one FC-A pair: both source refs, both raw quantities as read, and the one effective quantity */
export interface FcAPairEvidence {
  readonly rule: typeof FC_A_UNIQUE_EQUAL_PAIR;
  readonly authority: string;
  readonly unbound_ref: string;
  readonly bound_ref: string;
  /** the trusted New listing the bound row uses, and the only New listing the unbound row matches */
  readonly listing_id: string;
  readonly unbound_forecast_id: string | null;
  readonly bound_forecast_id: string | null;
  /** raw quantity text exactly as read (the Cell raw), never normalised in place */
  readonly unbound_raw_qty: string | null;
  readonly bound_raw_qty: string | null;
  /** canonical decimal text of the equal quantity (100 and 100.000 -> '100') */
  readonly effective_qty: string;
  readonly fc_snapshot_id: string | null;
}

export interface CollisionFinding {
  readonly collision_class: CollisionClass;
  /** machine reason, e.g. UNBOUND_ROW_SHARES_LISTING_WRITE_KEY */
  readonly reason: string;
  /** GS / module rule the finding applies (file:line), or the missing evidence */
  readonly evidence: string;
  /** row refs: snapshot_id + '#' + source_row_id */
  readonly rows: ReadonlyArray<string>;
}
export interface RowLineageView {
  readonly ref: string;
  readonly fc_snapshot_id: string | null;
  readonly snapshot_seq: number | null;
  readonly source_row_id: string;
  readonly forecast_id: string | null;
  readonly marketplace_sku_id: string | null;
  readonly condition_basis: string | null;
  readonly compat_marker: string | null;
  readonly listing_marker: string | null;
  /** quantity exactly as read (the Cell raw text) */
  readonly raw_qty: string | null;
  /** the input row, by reference, unchanged */
  readonly raw_row: ReconcileRowInput;
  readonly planning: RowPlanning;
}
export interface DemandKeyResult {
  readonly rule_version: string;
  readonly demand_key: string;
  readonly key_parts: { readonly year: string; readonly company: string; readonly country: string; readonly marketplace: string; readonly sku: string; readonly effective_condition: Condition };
  readonly status: PromotionStatus;
  /** distinct classes found among the key's findings; empty when the key has one row */
  readonly collision_classes: ReadonlyArray<CollisionClass>;
  readonly findings: ReadonlyArray<CollisionFinding>;
  /** decimal text; set ONLY when status = PROMOTABLE. Never computed for a paused key. */
  readonly promotable_qty: string | null;
  /** how promotable_qty was formed; null when paused */
  readonly quantity_rule: QuantityRule | null;
  /** set only when FC-A made the key PROMOTABLE: the pair's two refs, raw quantities and the one effective quantity */
  readonly fc_a_pair: FcAPairEvidence | null;
  /** refs whose quantity makes up promotable_qty (empty when paused). For an FC-A pair both refs are listed and the
   *  quantity is the ONE equal value, not their sum: a consumer must read promotable_qty, never add these rows. */
  readonly counted_rows: ReadonlyArray<string>;
  /** refs not counted because they are the same source seen again, or an earlier version (empty when paused) */
  readonly not_counted_rows: ReadonlyArray<string>;
  /** every row of the key with its full raw row and lineage, in input order */
  readonly rows: ReadonlyArray<RowLineageView>;
}
export interface ReconcileReport {
  readonly rule_version: string;
  readonly keys: ReadonlyArray<DemandKeyResult>;
  /** rows that failed condition.ts checks (condition / company / site / SKU / year / qty); untouched, with reasons */
  readonly not_plannable: ReadonlyArray<RowLineageView>;
  /** rows whose condition is UNKNOWN (missing column / untrusted source / unresolved binding): their demand is unknown, not zero */
  readonly unknown_condition_rows: number;
  readonly wired_into_planner: false;
}

// ------------------------------------------------------------------------------------------------ helpers
function cellTrim(c: Cell): string { return c.kind === 'VALUE' && c.raw !== null ? c.raw.trim() : ''; }
function cellOrNull(c: Cell): string | null { const t = cellTrim(c); return t === '' ? null : t; }
function refOf(r: FcRowInput): string { return (r.fc_snapshot_id ?? '') + '#' + r.source_row_id; }
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
function dateOrNull(c: Cell): string | null { const t = cellTrim(c); return DATE_RE.test(t) ? t : null; }
/** canonical text of every read value of a row (to prove "the same source seen twice") */
function rowContent(r: ReconcileRowInput): string {
  const cells: ReadonlyArray<Cell> = [r.year, r.company, r.country, r.marketplace, r.sku, r.qty, r.inventory_condition,
    r.forecast_binding_status, r.marketplace_sku_id, r.lineage.forecast_id, r.lineage.site_sku, r.lineage.source,
    r.lineage.forecast_status, r.lineage.created_at, r.lineage.updated_at];
  return JSON.stringify(cells.map((c) => (c.kind === 'ABSENT' ? ['A'] : ['V', c.raw])));
}
/** quantity identity of one version: qty + updated_at, both as read */
function versionContent(r: ReconcileRowInput): string { return JSON.stringify([cellTrim(r.qty), cellTrim(r.lineage.updated_at)]); }

const SCALE = 1000000n;
/** decimal text (condition.ts QTY_RE already passed) -> scaled integer; exact, no float */
function toScaled(t: string): bigint {
  const [i, f = ''] = t.split('.');
  return BigInt(i ?? '0') * SCALE + BigInt((f + '000000').slice(0, 6));
}
function fromScaled(v: bigint): string {
  const i = v / SCALE, f = (v % SCALE).toString().padStart(6, '0').replace(/0+$/, '');
  return f === '' ? i.toString() : i.toString() + '.' + f;
}
/** the same decimal grammar condition.ts QTY_RE accepts; re-checked here so FC-A never compares unverified text */
const EXACT_QTY_RE = /^[0-9]{1,15}(\.[0-9]{1,6})?$/;
/** exact decimal value of a quantity cell, or null when the text is not a verified decimal (never a float, never 0) */
function exactQty(c: Cell): bigint | null { const t = cellTrim(c); return EXACT_QTY_RE.test(t) ? toScaled(t) : null; }
/**
 * FC-A effective quantity: the ONE value of two exactly equal decimals (100 and 100.000 -> '100'). It is not a max,
 * min, first or sum: it is called only after equality was proven, and refuses (throws) if the values differ.
 */
function fcAEffectiveQty(a: Cell, b: Cell): string {
  const x = exactQty(a), y = exactQty(b);
  if (x === null || y === null || x !== y) throw new Error('FC_A_EFFECTIVE_QTY_WITHOUT_EQUALITY');
  return fromScaled(x);
}
/** the ONLY quantity combination in this module: called only for a key with no INSUFFICIENT_EVIDENCE finding */
function sumProvenSeparate(items: ReadonlyArray<ReconcileRowInput>): string {
  let s = 0n;
  for (const r of items) s += toScaled(cellTrim(r.qty));
  return fromScaled(s);
}

/** New listings that match an unbound row's scope, as the import's legacy match does (04_:945: trimmed, blank = NEW) */
function newListingsForScope(row: FcRowInput, listing: ListingView): string[] {
  const out: string[] = [];
  for (const l of listing.by_id.values()) {
    const cond = isBlankText(l.raw_inventory_condition) ? 'NEW' : (l.raw_inventory_condition ?? '').trim();
    if (cond !== 'NEW') continue;
    if (l.company.trim() === cellTrim(row.company) && l.country.trim() === cellTrim(row.country) &&
        l.marketplace.trim() === cellTrim(row.marketplace) && l.sku.trim() === cellTrim(row.sku)) out.push(l.marketplace_sku_id.trim());
  }
  return out.sort();
}

interface Item { readonly row: ReconcileRowInput; readonly plan: RowPlanning; readonly ref: string }

function view(it: Item, ctx: ReconcileContext): RowLineageView {
  const r = it.row, c = it.plan.condition;
  return Object.freeze({
    ref: it.ref, fc_snapshot_id: r.fc_snapshot_id,
    snapshot_seq: r.fc_snapshot_id === null ? null : (ctx.snapshot_seq.get(r.fc_snapshot_id) ?? null),
    source_row_id: r.source_row_id, forecast_id: cellOrNull(r.lineage.forecast_id), marketplace_sku_id: cellOrNull(r.marketplace_sku_id),
    condition_basis: c.basis, compat_marker: c.compat_marker, listing_marker: c.listing_marker,
    raw_qty: r.qty.kind === 'VALUE' ? r.qty.raw : null, raw_row: r, planning: it.plan
  });
}

// ------------------------------------------------------------------------------------------------ classification
interface Classified { readonly findings: CollisionFinding[]; readonly counted: Item[]; readonly notCounted: Item[]; readonly fcA: FcAPairEvidence | null }

/**
 * Owner FC-A on exactly two logical rows of one demand key, one unbound and one bound (TRUSTED_LISTING). Every premise
 * must hold; the first one that does not gives an INSUFFICIENT_EVIDENCE reason (PAUSED_QUANTITY). Returns the pair
 * evidence only when all premises hold. Reads only; never touches a row.
 */
function judgeFcA(unbound: Item, bound: Item, listing: ListingView,
  insufficient: (reason: string, evidence: string, rows: ReadonlyArray<Item>) => void): FcAPairEvidence | null {
  const pair = [unbound, bound];
  if (listing.status !== 'OK' || listing.snapshot_id === null) { insufficient('LISTING_SOURCE_NOT_TRUSTED', 'the listing source is ' + listing.status + '; the unbound row cannot be related to the bound row', pair); return null; }
  const matches = newListingsForScope(unbound.row, listing);
  const boundId = cellTrim(bound.row.marketplace_sku_id);
  if (!(matches.length === 1 && matches[0] === boundId)) {
    insufficient('UNBOUND_ROW_LISTING_MATCH_AMBIGUOUS', 'the unbound New row matches ' + matches.length + ' New listing(s) [' + matches.join(',') + ']; it cannot be tied to or separated from the bound row on ' + boundId + ' (04_:944-946); FC-A needs exactly one', pair);
    return null;
  }
  if (cellTrim(bound.row.forecast_binding_status).toUpperCase() !== 'BOUND') {
    insufficient('FC_A_BOUND_ROW_NOT_MARKED_BOUND', 'the listing row carries no BOUND forecast_binding_status (04_:633, 04_:975, 04_:1001); FC-A covers a BOUND NEW row only', pair);
    return null;
  }
  if (unbound.row.fc_snapshot_id === null || unbound.row.fc_snapshot_id !== bound.row.fc_snapshot_id) {
    insufficient('FC_A_PAIR_REVISION_ORDER_UNPROVEN', 'the two rows come from different FC snapshots (' + String(unbound.row.fc_snapshot_id) + ' / ' + String(bound.row.fc_snapshot_id) + '); which one is current is not proven', pair);
    return null;
  }
  const qu = exactQty(unbound.row.qty), qb = exactQty(bound.row.qty);
  if (qu === null || qb === null || qu !== qb) {
    insufficient('FC_A_PAIR_QUANTITY_DIFFERENT', 'unique unbound + BOUND pair on listing ' + boundId + ' with different quantities (' + JSON.stringify(unbound.row.qty.kind === 'VALUE' ? unbound.row.qty.raw : null) + ' / ' + JSON.stringify(bound.row.qty.kind === 'VALUE' ? bound.row.qty.raw : null) + '); FC-A promotes only equal quantities, never max / min / first / sum', pair);
    return null;
  }
  return Object.freeze({
    rule: FC_A_UNIQUE_EQUAL_PAIR, authority: FC_A_AUTHORITY, unbound_ref: unbound.ref, bound_ref: bound.ref, listing_id: boundId,
    unbound_forecast_id: cellOrNull(unbound.row.lineage.forecast_id), bound_forecast_id: cellOrNull(bound.row.lineage.forecast_id),
    unbound_raw_qty: unbound.row.qty.kind === 'VALUE' ? unbound.row.qty.raw : null, bound_raw_qty: bound.row.qty.kind === 'VALUE' ? bound.row.qty.raw : null,
    effective_qty: fcAEffectiveQty(unbound.row.qty, bound.row.qty), fc_snapshot_id: bound.row.fc_snapshot_id
  });
}

function classifyKey(items: ReadonlyArray<Item>, listing: ListingView, ctx: ReconcileContext): Classified {
  const findings: CollisionFinding[] = [];
  const insufficient = (reason: string, evidence: string, rows: ReadonlyArray<Item>): void => {
    findings.push(Object.freeze({ collision_class: 'INSUFFICIENT_EVIDENCE', reason, evidence, rows: Object.freeze(rows.map((x) => x.ref)) }));
  };
  const found = (cls: CollisionClass, reason: string, evidence: string, rows: ReadonlyArray<Item>): void => {
    findings.push(Object.freeze({ collision_class: cls, reason, evidence, rows: Object.freeze(rows.map((x) => x.ref)) }));
  };
  const notCounted: Item[] = [];

  // 1. the same source row (snapshot + source_row_id) seen more than once
  const bySource = new Map<string, Item[]>();
  for (const it of items) { const k = it.ref; const a = bySource.get(k); if (a) a.push(it); else bySource.set(k, [it]); }
  const reps: Item[] = [];
  for (const group of bySource.values()) {
    const first = group[0];
    if (first === undefined) continue;
    reps.push(first);
    if (group.length === 1) continue;
    const same = group.every((g) => rowContent(g.row) === rowContent(first.row));
    if (same) { found('SAME_SOURCE_DUPLICATE', 'SAME_SOURCE_ROW_READ_TWICE', 'identical snapshot id, source row id and every read value', group); notCounted.push(...group.slice(1)); }
    else insufficient('SAME_SOURCE_ROW_CONFLICT', 'one source row read with different values; no field says which read is right', group);
  }

  // 2. the same forecast_id (one logical forecast, 04_:707 / 04_:749 / 04_:988) across rows
  const byFid = new Map<string, Item[]>();
  const noFid: Item[] = [];
  for (const it of reps) {
    const fid = cellOrNull(it.row.lineage.forecast_id);
    if (fid === null) { noFid.push(it); continue; }
    const a = byFid.get(fid); if (a) a.push(it); else byFid.set(fid, [it]);
  }
  const logical: Item[] = [...noFid];
  for (const [fid, group] of byFid) {
    const head = group[0];
    if (head === undefined) continue;
    if (group.length === 1) { logical.push(head); continue; }
    const snaps = group.map((g) => g.row.fc_snapshot_id ?? '');
    if (new Set(snaps).size !== snaps.length) {
      insufficient('FORECAST_ID_REPEATED_IN_ONE_SNAPSHOT', 'forecast_id ' + fid + ' on two source rows of one snapshot; the import never writes that (04_:988, 04_:990-992), and no field says which row is current', group);
      logical.push(...group);
      continue;
    }
    if (group.every((g) => versionContent(g.row) === versionContent(head.row))) {
      found('SAME_SOURCE_DUPLICATE', 'SAME_FORECAST_VERSION_IN_TWO_SNAPSHOTS', 'forecast_id ' + fid + ' with the same updated_at and quantity in each snapshot', group);
      logical.push(head); notCounted.push(...group.slice(1));
      continue;
    }
    // a revision needs a trusted snapshot order AND a strictly later updated_at in the same direction
    const ordered = group.map((g) => ({ g, seq: ctx.snapshot_seq.get(g.row.fc_snapshot_id ?? ''), upd: dateOrNull(g.row.lineage.updated_at) }));
    const provable = ordered.every((o) => o.seq !== undefined && o.upd !== null);
    if (!provable) {
      insufficient('REVISION_ORDER_UNPROVEN', 'forecast_id ' + fid + ' changed between snapshots, but a snapshot sequence or a yyyy-MM-dd updated_at (04_:958) is missing', group);
      logical.push(...group);
      continue;
    }
    const sorted = ordered.slice().sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    let strict = true;
    for (let i = 1; i < sorted.length; i++) {
      const p = sorted[i - 1], q = sorted[i];
      if (p === undefined || q === undefined || !((p.seq ?? 0) < (q.seq ?? 0)) || !((p.upd ?? '') < (q.upd ?? ''))) strict = false;
    }
    const last = sorted[sorted.length - 1];
    if (!strict || last === undefined) {
      insufficient('REVISION_ORDER_UNPROVEN', 'forecast_id ' + fid + ' changed between snapshots, but snapshot sequence and updated_at (a date, 04_:958) do not both strictly increase together', group);
      logical.push(...group);
      continue;
    }
    found('REVISION_REPLACEMENT', 'LATER_VERSION_OF_SAME_FORECAST_ID', 'forecast_id ' + fid + ' is preserved on update (04_:749, 04_:988); the later snapshot has a later updated_at', group);
    logical.push(last.g); notCounted.push(...sorted.slice(0, -1).map((o) => o.g));
  }

  // 3a. Owner FC-A: exactly two logical rows, one unbound + one bound, and nothing already unproven on this key
  const a0 = logical[0], b0 = logical[1];
  if (logical.length === 2 && a0 !== undefined && b0 !== undefined && !findings.some((f) => f.collision_class === 'INSUFFICIENT_EVIDENCE')) {
    const aB = a0.plan.condition.basis === 'TRUSTED_LISTING', bB = b0.plan.condition.basis === 'TRUSTED_LISTING';
    if (aB !== bB) {
      const unbound = aB ? b0 : a0, bound = aB ? a0 : b0;
      const fcA = judgeFcA(unbound, bound, listing, insufficient);
      if (fcA !== null) found('UNIQUE_EQUAL_PAIR', FC_A_UNIQUE_EQUAL_PAIR, FC_A_AUTHORITY + '; the unbound New row matches only listing ' + fcA.listing_id + ', the bound row\'s, so both take write key year|' + fcA.listing_id + ' (04_:944-946); equal quantities count once', [unbound, bound]);
      return { findings, counted: logical, notCounted, fcA };
    }
  }
  // 3. distinct logical forecasts on one demand key: only a proof of separate listings counts as additive
  if (logical.length > 1) {
    for (const it of noFid) insufficient('FORECAST_ID_MISSING', 'no forecast_id, so the row cannot be told apart from the other rows of this key', [it]);
    for (let i = 0; i < logical.length; i++) for (let j = i + 1; j < logical.length; j++) {
      const a = logical[i], b = logical[j];
      if (a === undefined || b === undefined) continue;
      const fa = cellOrNull(a.row.lineage.forecast_id);
      if (fa !== null && fa === cellOrNull(b.row.lineage.forecast_id)) continue;   // one forecast_id: already judged in step 2
      const aBound = a.plan.condition.basis === 'TRUSTED_LISTING', bBound = b.plan.condition.basis === 'TRUSTED_LISTING';
      if (aBound && bBound) {
        const la = cellTrim(a.row.marketplace_sku_id), lb = cellTrim(b.row.marketplace_sku_id);
        if (la === lb) insufficient('SAME_LISTING_YEAR_TWO_FORECASTS', 'two forecasts on listing ' + la + ' and one year: the import write key collides and it refuses with FORECAST_DUPLICATE_LISTING_YEAR (04_:949-950)', [a, b]);
        else found('GENUINELY_ADDITIVE', 'DISTINCT_TRUSTED_LISTINGS', 'bound to different trusted listings ' + la + ' / ' + lb + ': separate import write keys (04_:931, 04_:949)', [a, b]);
        continue;
      }
      if (!aBound && !bBound) {
        insufficient('TWO_UNBOUND_ROWS_ONE_BUSINESS_KEY', 'two unbound rows on year+company+country+marketplace+sku, the old business key (04_:748); concurrent creates once left two rows under one key (04_:686-689)', [a, b]);
        continue;
      }
      const unbound = aBound ? b : a, bound = aBound ? a : b;
      if (listing.status !== 'OK' || listing.snapshot_id === null) { insufficient('LISTING_SOURCE_NOT_TRUSTED', 'the listing source is ' + listing.status + '; the unbound row cannot be related to the bound row', [a, b]); continue; }
      const matches = newListingsForScope(unbound.row, listing);
      const boundId = cellTrim(bound.row.marketplace_sku_id);
      if (matches.length === 1 && matches[0] === boundId) {
        insufficient('UNBOUND_ROW_SHARES_LISTING_WRITE_KEY', 'the unbound New row matches exactly one New listing (' + boundId + '), the one the bound row uses; the import gives both rows write key year|' + boundId + ' and refuses (04_:944-946, 04_:949-950). FC-A does not apply: the key has ' + logical.length + ' logical rows or an unproven finding, not exactly one unbound + one bound row', [a, b]);
      } else {
        insufficient('UNBOUND_ROW_LISTING_MATCH_AMBIGUOUS', 'the unbound New row matches ' + matches.length + ' New listing(s) [' + matches.join(',') + ']; it cannot be tied to or separated from the bound row on ' + boundId + ' (04_:944-946)', [a, b]);
      }
    }
  }
  return { findings, counted: logical, notCounted, fcA: null };
}

// ------------------------------------------------------------------------------------------------ public contract
const QTY_UNREAD = new Set(['FC_QTY_MISSING', 'FC_QTY_INVALID']);
function scopeOf(row: FcRowInput): string {
  return JSON.stringify([cellTrim(row.year), cellTrim(row.company), cellTrim(row.country), cellTrim(row.marketplace), cellTrim(row.sku)]);
}
/**
 * A not-plannable row whose demand could belong to a key: same year / company / country / marketplace / SKU text, and
 * either its condition is UNKNOWN (missing column, untrusted FC or Listing source, unresolved binding) or its condition
 * equals the key's but its quantity could not be read. Unknown is not zero, so such a row pauses the key's quantity.
 * EXCLUDED (an existing REVIEW_REQUIRED), INVALID and LIKE_NEW rows are refused by condition.ts and do not pause.
 */
function unresolvedFor(it: Item, eff: Condition): boolean {
  const c = it.plan.condition;
  if (c.status === 'UNKNOWN') return true;
  return c.status === 'RESOLVED' && c.effective_condition === eff && it.plan.reasons.some((r) => QTY_UNREAD.has(r));
}

/**
 * Lineage / collision report and quantity promotion contract. Writes nothing; returns a frozen report.
 * Rows are first checked one by one with condition.ts planningEligibility() (4B condition + company / site / SKU /
 * year / quantity checks, unchanged). Duplicate handling is done here, per demand key, instead of by the blanket
 * FC_DUPLICATE_KEY exclusion, so that a collision is PAUSED and visible rather than silently zero.
 * A demand key that is absent from the report has NO promoted quantity; it is not proven zero.
 */
export function reconcileFcQuantities(rows: ReadonlyArray<ReconcileRowInput>, listing: ListingView, ctx: ReconcileContext): ReconcileReport {
  const groups = new Map<string, Item[]>();
  const keyParts = new Map<string, DemandKeyResult['key_parts']>();
  const keyScope = new Map<string, string>();
  const notPlannable: Item[] = [];
  for (const row of rows) {
    const plan = planningEligibility([row], listing, ctx)[0];
    if (plan === undefined) continue;
    const it: Item = { row, plan, ref: refOf(row) };
    const eff = plan.condition.effective_condition;
    if (!plan.plannable || eff === null) { notPlannable.push(it); continue; }
    const parts = Object.freeze({ year: cellTrim(row.year), company: cellTrim(row.company), country: cellTrim(row.country), marketplace: cellTrim(row.marketplace), sku: cellTrim(row.sku), effective_condition: eff });
    const key = JSON.stringify([parts.year, parts.company, parts.country, parts.marketplace, parts.sku, parts.effective_condition]);
    const g = groups.get(key);
    if (g) g.push(it); else { groups.set(key, [it]); keyParts.set(key, parts); keyScope.set(key, scopeOf(row)); }
  }
  const keys: DemandKeyResult[] = [];
  for (const [key, items] of [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))) {
    const parts = keyParts.get(key);
    if (parts === undefined) continue;
    const unresolved = notPlannable.filter((np) => scopeOf(np.row) === keyScope.get(key) && unresolvedFor(np, parts.effective_condition));
    const views = Object.freeze([...items, ...unresolved].map((it) => view(it, ctx)));
    const c: Classified = items.length === 1 ? { findings: [], counted: items.slice(), notCounted: [], fcA: null } : classifyKey(items, listing, ctx);
    for (const u of unresolved) {
      c.findings.push(Object.freeze({ collision_class: 'INSUFFICIENT_EVIDENCE', reason: 'SAME_SCOPE_ROW_UNRESOLVED',
        evidence: 'a row on the same year/company/site/SKU is not plannable (' + u.plan.reasons.join(',') + '); its demand is unknown, not zero', rows: Object.freeze([u.ref]) }));
    }
    const classes = Object.freeze([...new Set(c.findings.map((f) => f.collision_class))].sort());
    const paused = c.findings.some((f) => f.collision_class === 'INSUFFICIENT_EVIDENCE');
    if (paused) {
      keys.push(Object.freeze({ rule_version: FC_RECONCILE_RULE_VERSION, demand_key: key, key_parts: parts, status: 'PAUSED_QUANTITY', collision_classes: classes,
        findings: Object.freeze(c.findings), promotable_qty: null, quantity_rule: null, fc_a_pair: null, counted_rows: Object.freeze([]), not_counted_rows: Object.freeze([]), rows: views }));
      continue;
    }
    keys.push(Object.freeze({ rule_version: FC_RECONCILE_RULE_VERSION, demand_key: key, key_parts: parts, status: 'PROMOTABLE', collision_classes: classes,
      findings: Object.freeze(c.findings),
      promotable_qty: c.fcA !== null ? c.fcA.effective_qty : sumProvenSeparate(c.counted.map((x) => x.row)),
      quantity_rule: c.fcA !== null ? FC_A_UNIQUE_EQUAL_PAIR : 'SUM_PROVEN_SEPARATE', fc_a_pair: c.fcA,
      counted_rows: Object.freeze(c.counted.map((x) => x.ref)), not_counted_rows: Object.freeze(c.notCounted.map((x) => x.ref)), rows: views }));
  }
  return Object.freeze({ rule_version: FC_RECONCILE_RULE_VERSION, keys: Object.freeze(keys), not_plannable: Object.freeze(notPlannable.map((it) => view(it, ctx))),
    unknown_condition_rows: notPlannable.filter((it) => it.plan.condition.status === 'UNKNOWN').length, wired_into_planner: false });
}

