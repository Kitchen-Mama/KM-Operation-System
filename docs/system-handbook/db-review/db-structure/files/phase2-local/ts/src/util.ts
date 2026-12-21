// CANDIDATE (offline, local only) - NOT the production server, NOT deployed, NOT a GS file.
// Scalar helpers of 39_document_runtime_service.gs @ pin dc5d7afd. Reference: po_document_preview.cjs (str/lc/uc/num/
// bool/cell/qty/poNumber/shipMonth). Tests: test/cores.test.ts (unit) + test/parity_cjs.test.ts (cjs <-> TS).

/** A value as read from a sheet / DB cell: anything. Types are not validation; every helper accepts unknown. */
export type Cell = unknown;
/** A row object as produced by sfoRowsAsObjects_ (header -> cell). */
export type Row = Readonly<Record<string, Cell>>;
/** A 2-D value grid (row 0 = header), the getDataRange().getValues() boundary. */
export type Grid = ReadonlyArray<ReadonlyArray<Cell>>;

/**
 * Port of `dgsStr_` (39_ 35-35) @ dc5d7afd. cjs: po_document_preview.cjs::str / canonical_checksum.cjs::str.
 * Test: test/parity_cjs.test.ts "parity: util".
 */
export function str(v: Cell): string { return String(v == null ? '' : v).trim(); }

/** Port of `dgsLc_` (39_ 40-40). cjs: po_document_preview.cjs (lc). Test: test/parity_cjs.test.ts "parity: util". */
export function lc(v: Cell): string { return str(v).toLowerCase(); }

/** Port of `dgsUc_` (39_ 41-41). cjs: po_document_preview.cjs (uc). Test: test/parity_cjs.test.ts "parity: util". */
export function uc(v: Cell): string { return str(v).toUpperCase(); }

/**
 * Port of `dgsNum_` (39_ 42-42): '' / null / undefined -> 0; commas stripped; NaN -> 0.
 * cjs: po_document_preview.cjs::num. Test: test/parity_cjs.test.ts "parity: util".
 */
export function num(v: Cell): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(String(v).replace(/,/g, '').trim());
  return isNaN(n) ? 0 : n;
}

/** Port of `dgsBool_` (39_ 43-43). cjs: po_document_preview.cjs::bool. Test: test/parity_cjs.test.ts "parity: util". */
export function bool(v: Cell): boolean {
  if (v === true) return true;
  const s = lc(v);
  return s === 'true' || s === 'yes' || s === 'y' || s === '1';
}

/** Port of `dgsCell_` (39_ 46-50). cjs: po_document_preview.cjs::cell. Test: test/parity_cjs.test.ts "parity: util". */
export function cell(v: Cell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? String(v) : '';
  return String(v);
}

/**
 * Port of `dgsQty_` (39_ 627-627): '' stays '', otherwise Number(text without commas) (may be NaN - pin behaviour).
 * cjs: po_document_preview.cjs::qty. Test: test/parity_cjs.test.ts "parity: util".
 */
export function qty(v: Cell): number | '' {
  const s = str(v);
  return s === '' ? '' : Number(s.replace(/,/g, ''));
}

/**
 * Port of `dgsPoNumber_` (39_ 628-632): boolean or blank -> ''; non-finite -> ''.
 * cjs: po_document_preview.cjs::poNumber. Test: test/parity_cjs.test.ts "parity: util".
 */
export function poNumber(v: Cell): number | '' {
  if (typeof v === 'boolean' || str(v) === '') return '';
  const n = Number(str(v).replace(/,/g, ''));
  return isFinite(n) ? n : '';
}

/** Port of `dgsShipMonth_` (39_ 621-624). cjs: po_document_preview.cjs::shipMonth. Test: test/parity_cjs.test.ts "parity: util". */
export function shipMonth(ymd: Cell): string {
  const m = /^(\d{4})[-\/](\d{2})/.exec(str(ymd));
  return m ? m[1] + '-' + m[2] : '';
}

/** Realm-independent Date test (Object.prototype.toString tag), as at the pin. Helper, not a pin unit. */
export function isDate(v: unknown): v is Date { return Object.prototype.toString.call(v) === '[object Date]'; }

/** Own-property test (never reads the prototype chain). Helper, not a pin unit. */
export function hasOwn(o: object, k: PropertyKey): boolean { return Object.prototype.hasOwnProperty.call(o, k); }

/** Read an own property only (undefined for inherited / absent). Used where the TS port declares a prototype-key safety difference. */
export function ownGet(o: unknown, k: string): unknown {
  if (o === null || o === undefined || (typeof o !== 'object' && typeof o !== 'function')) return undefined;
  return hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined;
}

/** Narrow unknown to a non-null, non-array object (runtime check; types are not validation). */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Read a property of an unknown value exactly the way the pin does (`o.k`): prototype chain included, and a null /
 * undefined `o` THROWS TypeError (as at the pin). Use ownGet() where a declared safety difference needs own keys only.
 */
export function prop(o: unknown, k: string): unknown {
  return (o as Record<string, unknown>)[k];
}
