// The ONE contract both sources implement: return the RAW rows (GENERAL columns of the observed headers) of the tables
// the slice needs, TOGETHER WITH the single source revision every returned row belongs to. Integrity (integrity.ts) and
// the read model (sku-read-model.ts) then run the SAME code over either source. No source filters, de-duplicates or
// repairs rows: a bad row reaches integrity and is quarantined there.
//
// SKU-DEV-INTEGRATION-PACK-1 (ADS2-I01): a snapshot is only returned when EVERY row of all three tables was read at ONE
// revision. The Supabase source reads through db/0005 page RPCs; each page is one SQL statement that reads the revision
// and the rows under the same snapshot and refuses (REVISION_CHANGED) when the revision differs from the first page's.
// A changing source is retried a bounded number of times and then FAILS (SOURCE_CHANGING) — never a mixed snapshot,
// never a partial success. A row count alone is not accepted as proof of one generation.
//
// A source never returns a partial table as if it were complete: a page cap, a count mismatch or a size over the
// configured ceiling is a failure (SOURCE_INCOMPLETE / SOURCE_TOO_LARGE), not a shorter list. An EMPTY table read at a
// valid revision is a success (zero rows), distinct from every failure below.
import type { ListingSnapshot, SharedSnapshot } from './integrity.ts';

export type SourceFailReason = 'TIMEOUT' | 'NETWORK' | 'UPSTREAM_5XX' | 'UPSTREAM_REJECTED' | 'UPSTREAM_FORBIDDEN' | 'BAD_RESPONSE'
  | 'SOURCE_INCOMPLETE' | 'SOURCE_TOO_LARGE'
  | 'SOURCE_CHANGING'          // the revision changed on every bounded attempt: no consistent snapshot could be read
  | 'REVISION_MISSING';        // the revision row the writers bump is absent: consistency cannot be proven -> refuse
export type SourceFail =
  | { ok: false; kind: 'MISSING'; missing: string[] }             // a required table is absent from the source
  | { ok: false; kind: 'UNAVAILABLE'; reason: SourceFailReason }
  | { ok: false; kind: 'AUTH_REJECTED' }                          // the user's token was refused by the data API mid-request
  | { ok: false; kind: 'ACCESS_REVOKED' }                         // the DB itself says this caller may not read SKU content now
  | { ok: false; kind: 'SLICE_DISABLED' };                        // listings: not wired in this slice

/** Opaque revision text (decimal digits of a bigint in the Supabase source). Compared only for equality. */
export type SourceRevision = string;
export const REVISION_RE = /^[0-9]{1,19}$/;

export interface SkuSource {
  /** sku_details + product_series + product_features, every row, GENERAL columns only, all at ONE revision. */
  loadShared(token: string): Promise<{ ok: true; snapshot: SharedSnapshot; revision: SourceRevision } | SourceFail>;
  /** companies + marketplaces + marketplace_skus. Disabled for routes in this slice. */
  loadListings(token: string): Promise<{ ok: true; snapshot: ListingSnapshot } | SourceFail>;
}
