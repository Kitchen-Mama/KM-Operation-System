// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// SourceAdapter reading the COMPLETE render source of one PO document job from the disposable DB, in ONE consistent
// snapshot (P2-INTEGRATION-02, agent B; replaces the per-table reads + static grids of round 1).
//
//   one session (provider.get()) -> pg_session.withSnapshot: exclusive hold + BEGIN ISOLATION LEVEL REPEATABLE READ
//   READ ONLY -> probe (isolation / read-only / pg_current_snapshot) -> for each table: header (information_schema,
//   non-sys_* columns in ordinal order) + rows (core.km_source_rows, 0011) -> core.km_po_source_version (same snapshot)
//   -> COMMIT.
//   tables: purchase_orders, purchase_order_lines, warehouses (C 0005), sku_details (core, 0011), document_templates
//   (ref, 0011). No static grid: passing staticGrids is refused (DB_SOURCE_STATIC_GRIDS_REMOVED); fixtures are seed SQL.
//
// Why REPEATABLE READ READ ONLY and not exclusive() alone: see pg_session.ts "consistent read snapshot". exclusive()
// only serialises this client; it never sent BEGIN, so each read used its own READ COMMITTED snapshot (Codex P1).
//
// Every row is validated field by field (row_validate.ts sourceRowCheck): a missing column, a non-text value, a stray
// key, a missing required column (SOURCE_TABLE_INCOMPLETE), an unknown PO (SOURCE_PO_UNKNOWN) or a version / row-count
// disagreement stops with a typed PersistError. A NULL business cell is a BLANK cell and becomes '' in the grid (the
// Sheets getValues() boundary the ported cores expect); it is counted per table in meta.tables[t].null_cells. An absent
// COLUMN is never turned into ''.
//
// Versions (contract CODE/contract: SourceAdapter.readSnapshot -> { tables, source_version, snapshot_kind }):
//   source_version = core.km_po_source_version(po).source_version, 'sv1:<sha256 hex>' over every row read (row text incl.
//   sys_row_version), computed INSIDE the same snapshot and cross-checked against the rows actually read.
//   template_key / template_version are NOT chosen here (the core's template selection does it); meta.templates lists
//   every template row read with its stored version text and sys_row_version.
// Write-time check: verifySourceVersion(conn, po, expected) inside the WRITER's transaction share-locks the existing
// source rows and compares the current version; a difference refuses with SOURCE_VERSION_DRIFT (definite: the caller
// must ROLLBACK; recovery = take a new snapshot). A concurrent INSERT of a new row (phantom) is not blocked by the share
// locks; the job's own re-read drift check stays the backstop for that case.
import { createHash } from 'node:crypto';
import { lit, withSnapshot, SnapshotError, PgError, SessionLostError } from './pg_session.ts';
import type { ExclusiveCapable, RawConn, RowCheck } from './pg_session.ts';
import { PersistError } from './contract.ts';
import type { SourceAdapter, SourceTables } from './contract.ts';
import { checkHeaderRow, sourceRowCheck, checkSourceVersionRow, SOURCE_TABLES } from './row_validate.ts';
import type { SourceTableName, SourceVersion, SourceRow } from './row_validate.ts';

export const DB_SOURCE_VERSION = 'DB_SOURCE_SNAPSHOT_V2';
export const SNAPSHOT_KIND = 'REPEATABLE_READ_READ_ONLY';
export const SOURCE_SNAPSHOT_FORMAT = 'KM_SOURCE_SNAPSHOT_V1';

type Grid = string[][];
const REL: Readonly<Record<SourceTableName, { schema: 'core' | 'ref'; table: string }>> = Object.freeze({
  purchase_orders: { schema: 'core', table: 'purchase_orders' },
  purchase_order_lines: { schema: 'core', table: 'purchase_order_lines' },
  warehouses: { schema: 'core', table: 'warehouses' },
  sku_details: { schema: 'core', table: 'sku_details' },
  document_templates: { schema: 'ref', table: 'document_templates' }
});
/** columns the ported identity / join / template / model cores read that exist in the header map; absent = refused. */
export const REQUIRED_COLUMNS: Readonly<Record<SourceTableName, ReadonlyArray<string>>> = Object.freeze({
  purchase_orders: ['purchase_order_id', 'po_no', 'km_po_no', 'warehouse_id', 'factory_id', 'supplier_id', 'supplier_name', 'order_date', 'expected_ship_date', 'currency'],
  purchase_order_lines: ['purchase_order_line_id', 'purchase_order_id', 'sku', 'series', 'ordered_qty', 'carton_qty', 'units_per_carton', 'unit_cost', 'line_amount', 'expected_ship_date'],
  warehouses: ['warehouse_id', 'warehouse_code', 'warehouse_name', 'company', 'is_factory_warehouse', 'is_active'],
  sku_details: ['sku', 'product_name', 'product_name_cn'],
  document_templates: ['template_id', 'template_key', 'document_type', 'related_entity_type', 'template_file_id', 'file_name_rule', 'template_version', 'status', 'is_active',
    'effective_from', 'effective_to', 'series', 'sku', 'supplier_id', 'factory_id', 'carrier_id', 'country', 'marketplace', 'language']
});

export interface SourceSessionProvider { get(): Promise<ExclusiveCapable>; }
export interface DbSourceOptions {
  provider: SourceSessionProvider;
  /** TEST SEAM: awaited inside the snapshot after each table's rows were read (two-connection interleaving tests). */
  testHooks?: { afterTable?: (table: SourceTableName) => Promise<void> };
  /** REMOVED in DB_SOURCE_SNAPSHOT_V2: passing it is refused (DB_SOURCE_STATIC_GRIDS_REMOVED). Seed SQL instead. */
  staticGrids?: unknown;
}
export interface DbSourceTableMeta { rows: number; digest: string; null_cells: number; }
export interface DbSourceTemplateMeta { template_id: string | null; template_key: string | null; template_version: string | null; sys_row_version: number; }
export interface DbSourceMeta {
  format: typeof SOURCE_SNAPSHOT_FORMAT; db_source: typeof DB_SOURCE_VERSION; purchase_order_id: string;
  snapshot_kind: typeof SNAPSHOT_KIND; isolation: 'repeatable read'; read_only: true;
  /** pg_current_snapshot() fixed by the first statement; every read below used it */
  snapshot: string; backend_pid: number;
  source_version: string;
  tables: Record<SourceTableName, DbSourceTableMeta>;
  templates: DbSourceTemplateMeta[];
  /** trimmed non-blank line SKUs without a sku_details row (legacy renders blank labels for them; reported, not hidden) */
  unmatched_line_skus: string[];
}
export interface DbSourceSnapshot { tables: SourceTables; source_version: string; snapshot_kind: typeof SNAPSHOT_KIND; meta: DbSourceMeta; }
export interface DbSource extends SourceAdapter {
  reads: number;
  readonly hooks: Array<{ times: number; hook: (po: string | number) => Promise<void> }>;
  inject(hook: (po: string | number) => Promise<void>, times?: number): void;
  readSnapshot(po: string | number): Promise<DbSourceSnapshot>;
  /** meta of a tables object this source returned (readTables / readSnapshot), else null */
  metaFor(tables: SourceTables): DbSourceMeta | null;
}

const HEADER_SQL = (schema: string, table: string): string =>
  "SELECT column_name AS c FROM information_schema.columns WHERE table_schema = " + lit(schema) + " AND table_name = " + lit(table) +
  " AND column_name NOT LIKE 'sys\\_%' ORDER BY ordinal_position";

function asPersist(e: unknown, stage: string): PersistError {
  if (e instanceof PersistError) return e;
  if (e instanceof SnapshotError) return new PersistError('SOURCE_SNAPSHOT_FAILED', true, stage + ': ' + e.message, { cause: e.code });
  if (e instanceof PgError) return new PersistError('SOURCE_READ_FAILED', true, stage + ': ' + e.pgMessage, { sqlstate: e.sqlstate, cause: e.code });
  if (e instanceof SessionLostError) return new PersistError('SOURCE_SESSION_LOST', true, stage + ': ' + e.message);
  return new PersistError('SOURCE_READ_FAILED', true, stage + ': ' + (e instanceof Error ? e.message : String(e)));
}
function rowsAsOf(c: { rows<R>(sql: string): Promise<R[]>; rowsAs?<R>(sql: string, k: RowCheck<R>): Promise<R[]> }): <R>(sql: string, k: RowCheck<R>) => Promise<R[]> {
  return <R>(sql: string, k: RowCheck<R>): Promise<R[]> => (typeof c.rowsAs === 'function' ? c.rowsAs(sql, k) : c.rows<unknown>(sql).then((v) => v.map((x, i) => k(x, i))));
}

export function createDbSource(o: DbSourceOptions): DbSource {
  if (!o || typeof o !== 'object' || !o.provider || typeof o.provider.get !== 'function') throw new PersistError('DB_SOURCE_OPTIONS_INVALID', true, 'provider');
  if (Object.prototype.hasOwnProperty.call(o, 'staticGrids')) {
    throw new PersistError('DB_SOURCE_STATIC_GRIDS_REMOVED', true, 'the formal DB source reads sku_details / document_templates from the DB (0011); seed fixtures as SQL (tests/source_fixtures.ts)');
  }
  const afterTable = o.testHooks && typeof o.testHooks.afterTable === 'function' ? o.testHooks.afterTable : null;
  const metas = new WeakMap<object, DbSourceMeta>();

  async function readSnapshot(po: string | number): Promise<DbSourceSnapshot> {
    api.reads++;
    for (const h of api.hooks) if (h.times > 0) { h.times--; await h.hook(po); break; }
    if (!(typeof po === 'string' || (typeof po === 'number' && Number.isFinite(po)))) throw new PersistError('SOURCE_PO_ID_INVALID', true, String(po));
    const id = String(po);
    let session: ExclusiveCapable;
    try { session = await o.provider.get(); } catch (e) { throw asPersist(e, 'session'); }
    let got: { grids: Record<SourceTableName, Grid>; rows: Record<SourceTableName, SourceRow[]>; nulls: Record<SourceTableName, number>; ver: SourceVersion; snapshot: string; pid: number };
    try {
      got = await withSnapshot(session, async (c) => {
        const grids: Partial<Record<SourceTableName, Grid>> = {}, rows: Partial<Record<SourceTableName, SourceRow[]>> = {}, nulls: Partial<Record<SourceTableName, number>> = {};
        for (const t of SOURCE_TABLES) {
          const rel = REL[t];
          const header = (await c.rowsAs(HEADER_SQL(rel.schema, rel.table), checkHeaderRow)).map((x) => x.c);
          if (!header.length) throw new PersistError('SOURCE_TABLE_MISSING', true, rel.schema + '.' + rel.table, { table: t });
          const missing = REQUIRED_COLUMNS[t].filter((h) => header.indexOf(h) < 0);
          if (missing.length) throw new PersistError('SOURCE_TABLE_INCOMPLETE', true, rel.schema + '.' + rel.table + ' lacks ' + missing.join(','), { table: t, missing });
          const rs = await c.rowsAs('SELECT ord, r, r::text AS rt FROM core.km_source_rows(' + lit(id) + ', ' + lit(t) + ') ORDER BY ord', sourceRowCheck(t, header));
          rs.forEach((r, i) => { if (r.ord !== i + 1) throw new PersistError('SOURCE_ROW_ORDER_INVALID', true, t + ' ord ' + r.ord + ' at ' + (i + 1)); });
          let n = 0;
          const g: Grid = [header.slice()];
          for (const r of rs) g.push(header.map((h) => { const v = r.cells[h]; if (v === null || v === undefined) { n++; return ''; } return v; }));
          grids[t] = g; rows[t] = rs; nulls[t] = n;
          if (afterTable) await afterTable(t);
        }
        const vr = await c.rowsAs('SELECT core.km_po_source_version(' + lit(id) + ') AS v', checkSourceVersionRow);
        const ver = vr[0];
        if (vr.length !== 1 || !ver) throw new PersistError('SOURCE_VERSION_UNREADABLE', true, 'rows ' + vr.length);
        const done = (x: Partial<Record<SourceTableName, Grid>>): x is Record<SourceTableName, Grid> => SOURCE_TABLES.every((t) => Array.isArray(x[t]));
        const doneR = (x: Partial<Record<SourceTableName, SourceRow[]>>): x is Record<SourceTableName, SourceRow[]> => SOURCE_TABLES.every((t) => Array.isArray(x[t]));
        const doneN = (x: Partial<Record<SourceTableName, number>>): x is Record<SourceTableName, number> => SOURCE_TABLES.every((t) => typeof x[t] === 'number');
        if (!done(grids) || !doneR(rows) || !doneN(nulls)) throw new PersistError('SOURCE_SNAPSHOT_INCOMPLETE', true, id);
        // bind the version to the rows actually read: same count AND sha256 of the same row texts in the same order. Under
        // REPEATABLE READ this always holds; a mismatch means the reads were not one snapshot -> refuse, never mix.
        for (const t of SOURCE_TABLES) {
          const mine = createHash('sha256').update(rows[t].map((r) => r.text).join('\n'), 'utf8').digest('hex');
          if (ver.tables[t].rows !== rows[t].length || ver.tables[t].digest !== mine) {
            throw new PersistError('SOURCE_SNAPSHOT_INCONSISTENT', true, t + ' read ' + rows[t].length + ' rows / ' + mine.slice(0, 12) + ', version has ' + ver.tables[t].rows + ' / ' + ver.tables[t].digest.slice(0, 12),
              { table: t, rows_read: rows[t].length, rows_versioned: ver.tables[t].rows });
          }
        }
        return { grids, rows, nulls, ver, snapshot: c.info.snapshot, pid: c.info.backend_pid };
      });
    } catch (e) { throw asPersist(e, 'snapshot'); }
    if (got.rows.purchase_orders.length < 1) throw new PersistError('SOURCE_PO_UNKNOWN', true, id);
    const skuSet = new Set(got.rows.sku_details.map((r) => (r.cells['sku'] ?? '').trim()));
    const unmatched: string[] = [];
    for (const l of got.rows.purchase_order_lines) { const s = (l.cells['sku'] ?? '').trim(); if (s && !skuSet.has(s) && unmatched.indexOf(s) < 0) unmatched.push(s); }
    const tablesMeta: Partial<Record<SourceTableName, DbSourceTableMeta>> = {};
    for (const t of SOURCE_TABLES) tablesMeta[t] = { rows: got.ver.tables[t].rows, digest: got.ver.tables[t].digest, null_cells: got.nulls[t] };
    const fullMeta = (x: Partial<Record<SourceTableName, DbSourceTableMeta>>): x is Record<SourceTableName, DbSourceTableMeta> => SOURCE_TABLES.every((t) => !!x[t]);
    if (!fullMeta(tablesMeta)) throw new PersistError('SOURCE_SNAPSHOT_INCOMPLETE', true, id);
    const meta: DbSourceMeta = {
      format: SOURCE_SNAPSHOT_FORMAT, db_source: DB_SOURCE_VERSION, purchase_order_id: id, snapshot_kind: SNAPSHOT_KIND, isolation: 'repeatable read', read_only: true,
      snapshot: got.snapshot, backend_pid: got.pid, source_version: got.ver.source_version, tables: tablesMeta,
      templates: got.rows.document_templates.map((r) => ({ template_id: r.cells['template_id'] ?? null, template_key: r.cells['template_key'] ?? null, template_version: r.cells['template_version'] ?? null, sys_row_version: r.sys.sys_row_version })),
      unmatched_line_skus: unmatched
    };
    const tables: SourceTables = {
      purchase_orders: got.grids.purchase_orders, purchase_order_lines: got.grids.purchase_order_lines, warehouses: got.grids.warehouses,
      sku_details: got.grids.sku_details, document_templates: got.grids.document_templates
    };
    metas.set(tables, meta);
    return { tables, source_version: meta.source_version, snapshot_kind: SNAPSHOT_KIND, meta };
  }

  const api: DbSource = {
    reads: 0,
    hooks: [],
    inject(hook, times) { api.hooks.push({ hook, times: times ?? 1 }); },
    readSnapshot,
    async readTables(po: string | number): Promise<SourceTables> { return (await readSnapshot(po)).tables; },
    metaFor(tables: SourceTables): DbSourceMeta | null { return tables && typeof tables === 'object' ? metas.get(tables) ?? null : null; }
  };
  return api;
}

/** Current KM_SOURCE_VERSION_V1 of a PO's source scope at the caller's statement snapshot (no locks). */
export async function readSourceVersion(c: RawConn | { rows<R>(sql: string): Promise<R[]>; rowsAs?<R>(sql: string, k: RowCheck<R>): Promise<R[]> }, po: string | number): Promise<SourceVersion> {
  const r = await rowsAsOf(c)('SELECT core.km_po_source_version(' + lit(String(po)) + ') AS v', checkSourceVersionRow);
  if (r.length !== 1 || !r[0]) throw new PersistError('SOURCE_VERSION_UNREADABLE', true, String(po));
  return r[0];
}

/**
 * Write-time check, to be called INSIDE the writer's transaction before it commits (e.g. pg_store.put on the first
 * RENDER_PENDING, agent A). Share-locks the existing source rows (core.km_po_source_lock) and compares the current
 * version with the snapshot's. Equal -> returns the current version (rows stay share-locked until the caller's COMMIT /
 * ROLLBACK, so they cannot change in between). Different -> PersistError SOURCE_VERSION_DRIFT, definite: true, detail
 * { purchase_order_id, expected, current, changed_tables }: the caller MUST ROLLBACK (nothing of its transaction may be
 * committed) and recovers by reading a new snapshot (job semantics: re-prepare; a changed render digest is a new version).
 */
export async function verifySourceVersion(c: RawConn | { rows<R>(sql: string): Promise<R[]>; rowsAs?<R>(sql: string, k: RowCheck<R>): Promise<R[]> }, po: string | number, expected: string | DbSourceMeta): Promise<SourceVersion> {
  const want = typeof expected === 'string' ? expected : expected.source_version;
  if (typeof want !== 'string' || !/^sv1:[0-9a-f]{64}$/.test(want)) throw new PersistError('SOURCE_VERSION_EXPECTED_INVALID', true, String(want));
  let cur: SourceVersion;
  try {
    const r = await rowsAsOf(c)('SELECT core.km_po_source_lock(' + lit(String(po)) + ') AS v', checkSourceVersionRow);
    if (r.length !== 1 || !r[0]) throw new PersistError('SOURCE_VERSION_UNREADABLE', true, String(po));
    cur = r[0];
  } catch (e) { throw asPersist(e, 'verify'); }
  if (cur.source_version !== want) {
    const changed = typeof expected === 'string' ? [] : SOURCE_TABLES.filter((t) => expected.tables[t].digest !== cur.tables[t].digest || expected.tables[t].rows !== cur.tables[t].rows);
    throw new PersistError('SOURCE_VERSION_DRIFT', true, 'source of PO ' + String(po) + ' changed between snapshot and write',
      { purchase_order_id: String(po), expected: want, current: cur.source_version, changed_tables: changed });
  }
  return cur;
}
