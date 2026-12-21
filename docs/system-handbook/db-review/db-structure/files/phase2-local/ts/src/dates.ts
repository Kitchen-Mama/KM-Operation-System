// CANDIDATE (offline, local only) - NOT the production server, NOT deployed, NOT a GS file.
// Date boundary of the PO document path @ pin dc5d7afd. The only Apps Script service in the closure is
// Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); here it is an INJECTED formatYmd(date, timeZone)
// with an explicit time zone (never the process zone, never a default). cjs reference: po_document_preview.cjs.
import { str, isDate } from './util.ts';
import type { CoreAdapters, ResolvedCore } from './adapters.ts';

const DGS_DATE_RE = /^(\d{4})([-\/])(\d\d)\2(\d\d)(?:[T ]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-][01]\d:[0-5]\d)?)?$/;
const PROC_ZONED_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

export type FormatYmd = (date: Date, timeZone: string) => string;
export type DateOnlyFn = (v: unknown, timeZone: string) => string | null;
export type ProcDateOnlyFn = (v: unknown, timeZone: string) => string;

/**
 * Port of `dgsDateOnly_` (39_ 173-183) @ dc5d7afd with the date service injected: Date -> formatYmd (invalid -> null);
 * blank -> ''; 'YYYY-MM-DD' / 'YYYY/MM/DD' [time] without zone -> the text date; with zone -> formatYmd(instant);
 * anything else -> null. cjs: po_document_preview.cjs::makeDateOnly. Test: test/parity_cjs.test.ts "parity: dates".
 */
export function makeDateOnly(formatYmd: unknown): DateOnlyFn {
  if (typeof formatYmd !== 'function') throw new Error('ADAPTER_MISSING: formatYmd');
  const fmt = formatYmd as FormatYmd;
  return function dateOnly(v: unknown, tz: string): string | null {
    const s = str(v);
    let d: Date | null = isDate(v) ? v : null;
    if (!d) {
      if (!s) return '';
      const m = DGS_DATE_RE.exec(s);
      if (!m) return null;
      const y = m[1] as string, mo = m[3] as string, da = m[4] as string;
      // the pin compares the strings with numbers (implicit conversion); same here via Number().
      if (Number(mo) < 1 || Number(mo) > 12 || Number(da) < 1 || Number(da) > new Date(Date.UTC(Number(y), Number(mo), 0)).getUTCDate()) return null;
      if (!m[6]) return y + '-' + mo + '-' + da;
      d = new Date(s.replace(/\//g, '-').replace(' ', 'T'));
    }
    return isNaN(d.getTime()) ? null : fmt(d, tz);
  };
}

/**
 * Port of `procurementDateOnly_` (13_ 127-141) @ dc5d7afd with the date service injected. Free text falls back to the
 * V8 Date parser (engine local zone for zone-less text: documented process-TZ dependency D2; inject your own to avoid).
 * cjs: po_document_preview.cjs::makeProcurementDateOnly. Test: test/parity_cjs.test.ts "parity: dates".
 */
export function makeProcurementDateOnly(formatYmd: unknown): ProcDateOnlyFn {
  if (typeof formatYmd !== 'function') throw new Error('ADAPTER_MISSING: formatYmd');
  const fmt = formatYmd as FormatYmd;
  return function procurementDateOnly(v: unknown, tz: string): string {
    if (v === '' || v == null) return '';
    if (isDate(v)) return isNaN(v.getTime()) ? '' : fmt(v, tz);
    const s = String(v).trim();
    if (!s) return '';
    const zoned = PROC_ZONED_RE.test(s);
    const m = zoned ? null : s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    const d = new Date(s);
    return isNaN(d.getTime()) ? s : fmt(d, tz);
  };
}

/**
 * Reference formatYmd on Intl.DateTimeFormat (IANA data of this Node build). NOT proven equal to Apps Script
 * Utilities.formatDate. Not a pin unit. cjs: po_document_preview.cjs::intlFormatYmd. Test: test/parity_cjs.test.ts "parity: dates".
 */
export function intlFormatYmd(date: Date, tz: string): string {
  if (typeof tz !== 'string' || !tz) throw new Error('ADAPTER_MISSING: timeZone');
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', era: 'short', calendar: 'gregory', numberingSystem: 'latn' }).formatToParts(date);
  const get = (t: string): string => { for (const p of parts) if (p.type === t) return p.value; return ''; };
  let y = get('year');
  if (get('era') !== 'AD' && get('era') !== 'A') throw new RangeError('DATE_OUT_OF_RANGE: year before 1 CE');
  while (y.length < 4) y = '0' + y;
  return y + '-' + get('month') + '-' + get('day');
}

/**
 * Runtime validation + resolution of the core date adapters (timeZone required; formatYmd or dateOnly +
 * procurementDateOnly). cjs: po_document_preview.cjs::resolveAdapters. Test: test/cores.test.ts "adapters: core".
 */
export function resolveAdapters(adapters: CoreAdapters | null | undefined): ResolvedCore {
  const a: Partial<CoreAdapters> = adapters || {};
  if (typeof a.timeZone !== 'string' || !a.timeZone) throw new Error('ADAPTER_MISSING: timeZone');
  const tz = a.timeZone;
  const dateOnly: DateOnlyFn = typeof a.dateOnly === 'function' ? a.dateOnly : makeDateOnly(a.formatYmd);
  const procDateOnly: ProcDateOnlyFn = typeof a.procurementDateOnly === 'function' ? a.procurementDateOnly : makeProcurementDateOnly(a.formatYmd);
  return {
    timeZone: tz,
    dateOnly: (v: unknown) => dateOnly(v, tz),
    procurementDateOnly: (v: unknown) => procDateOnly(v, tz),
    today: a.today,
    injected: typeof a.dateOnly === 'function' ? 'dateOnly' : 'formatYmd'
  };
}
