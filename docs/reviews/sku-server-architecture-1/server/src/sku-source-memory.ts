// Memory source for offline tests: returns the synthetic RAW rows exactly as given (no filtering, no de-duplication,
// no Map collapse). It projects every row to the GENERAL columns, like the Supabase select list, so a test cannot
// "see" a sensitive column the real reader would never fetch. Integrity runs afterwards, identically for both sources.
// The whole snapshot is taken in one synchronous step, so it is trivially one revision: `revision` (default '1') is
// returned as-is; a test changes it to model a writer between two HTTP requests.
import type { ListingSnapshot, Row, SharedSnapshot } from './integrity.ts';
import type { SkuSource, SourceFail, SourceRevision } from './sku-source.ts';
import type { TableName } from './contract/register.generated.ts';
import { selectList } from './contract/projection.ts';

export type SynRows = { [T in TableName]: Row[] } & { down?: boolean; missing?: TableName[]; revision?: string; revoked?: boolean };

const project = (t: TableName, rows: readonly Row[]): Row[] => {
  const cols = selectList(t);
  return rows.map(r => { const o: Record<string, unknown> = {}; for (const c of cols) if (c in r) o[c] = r[c]; return Object.freeze(o); });
};

export function createMemorySkuSource(rows: SynRows): SkuSource {
  const fail = (tables: TableName[]): SourceFail | null => {
    if (rows.down) return { ok: false, kind: 'UNAVAILABLE', reason: 'NETWORK' };
    if (rows.revoked) return { ok: false, kind: 'ACCESS_REVOKED' };
    const missing = tables.filter(t => (rows.missing ?? []).includes(t));
    return missing.length ? { ok: false, kind: 'MISSING', missing } : null;
  };
  return {
    async loadShared(): Promise<{ ok: true; snapshot: SharedSnapshot; revision: SourceRevision } | SourceFail> {
      const f = fail(['sku_details', 'product_series', 'product_features']); if (f) return f;
      return { ok: true, revision: rows.revision ?? '1', snapshot: { sku_details: project('sku_details', rows.sku_details), product_series: project('product_series', rows.product_series),
        product_features: project('product_features', rows.product_features) } };
    },
    async loadListings(): Promise<{ ok: true; snapshot: ListingSnapshot } | SourceFail> {
      const f = fail(['company_legal_entities', 'marketplaces', 'marketplace_skus']); if (f) return f;
      return { ok: true, snapshot: { company_legal_entities: project('company_legal_entities', rows.company_legal_entities),
        marketplaces: project('marketplaces', rows.marketplaces), marketplace_skus: project('marketplace_skus', rows.marketplace_skus) } };
    },
  };
}
