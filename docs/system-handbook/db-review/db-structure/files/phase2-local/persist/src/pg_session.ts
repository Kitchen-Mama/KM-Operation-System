// CANDIDATE (offline, local only) - NOT the production server, NOT deployed.
// Long-lived psql session over pipes (no npm driver installed: only the Owner-approved PostgreSQL 17.12 binaries).
//
// Protocol: each request writes "<sql>;" then two psql meta lines:
//   \echo __KME_<n>__ :LAST_ERROR_MESSAGE
//   \echo __KMS_<n>__ :ERROR :SQLSTATE
// and reads stdout until the __KMS_<n>__ line. psql runs with ON_ERROR_STOP=0, -A -t -q, so a failed statement
// reports ERROR=true + SQLSTATE and the session stays usable (inside a transaction the transaction is aborted; the
// caller must ROLLBACK). One statement per request, never a batch: a later statement can never run after a failed one.
// Result rows are always produced as ONE json line (WITH km_rows_ AS (<sql>) SELECT coalesce(json_agg(km_rows_), '[]') FROM km_rows_; a result column named like the CTE would otherwise be aggregated instead of the row), so
// newlines in values are JSON-escaped and line framing is safe.
//
// Safety: the connection target is ONLY an explicit postgresql://<user>@127.0.0.1:<port>/<db> URL (assertDisposableUrl).
// psql gets an empty environment except PGCLIENTENCODING, PGPASSFILE/PGSERVICEFILE/PGSYSCONFDIR pointing to a
// non-existent file, LC_ALL/LANG=C and the Windows SystemRoot variable (same rule as db/tools/run_db_tests.cjs).
// No environment variable or config file is ever used to find a database.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { isAbsolute, basename, join, dirname } from 'node:path';

export class PgError extends Error {
  readonly sqlstate: string;
  readonly pgMessage: string;
  constructor(sqlstate: string, pgMessage: string) {
    super('PG_ERROR ' + sqlstate + ' ' + pgMessage);
    this.sqlstate = sqlstate;
    this.pgMessage = pgMessage;
  }
  /** stable code: the raised KM code (audit.km_raise message) or PG_<sqlstate> */
  get code(): string { return /^[A-Z][A-Z0-9_]{2,63}$/.test(this.pgMessage) ? this.pgMessage : 'PG_' + this.sqlstate; }
}
export class SessionLostError extends Error {
  readonly code = 'PG_SESSION_LOST';
  constructor(detail: string) { super('PG_SESSION_LOST: ' + detail); }
}

const LOOPBACK = '127.0.0.1';
/** Refuses anything but postgresql://<user>@127.0.0.1:<port>/<db> (no password, no query string, no host list). */
export function assertDisposableUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('REFUSE_URL_UNPARSEABLE'); }
  if (u.protocol !== 'postgresql:') throw new Error('REFUSE_URL_SCHEME');
  if (u.hostname !== LOOPBACK) throw new Error('REFUSE_NON_LOOPBACK_HOST');
  if (u.search || u.hash || u.password) throw new Error('REFUSE_URL_PARAMETERS');
  if (!/^\d{4,5}$/.test(u.port)) throw new Error('REFUSE_PORT_NOT_EXPLICIT');
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(decodeURIComponent(u.pathname.replace(/^\//, '')))) throw new Error('REFUSE_DB_NAME');
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(u.username)) throw new Error('REFUSE_DB_USER');
  return u;
}
export function assertPsqlPath(p: string): string {
  if (!isAbsolute(p)) throw new Error('REFUSE_PSQL_NOT_ABSOLUTE');
  if (!/^psql(\.exe)?$/i.test(basename(p))) throw new Error('REFUSE_PSQL_NAME');
  return p;
}

function namedEnv(name: 'SystemRoot'): string | undefined {
  const v = process.env[name];
  return typeof v === 'string' ? v : undefined;
}
export function psqlEnv(psqlPath: string): Record<string, string> {
  const nowhere = join(dirname(psqlPath), '__km_no_such_pg_file__');
  const env: Record<string, string> = { PGCLIENTENCODING: 'UTF8', PGPASSFILE: nowhere, PGSERVICEFILE: nowhere, PGSYSCONFDIR: nowhere, LC_ALL: 'C', LANG: 'C' };
  const sr = namedEnv('SystemRoot'); if (sr) env['SystemRoot'] = sr;
  return env;
}

/** SQL text literal ('' quoting, standard_conforming_strings). NULL for null. */
export function lit(v: string | number | bigint | boolean | null | undefined): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('SQL_LITERAL_NON_FINITE'); return String(v); }
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v.indexOf('\u0000') >= 0) throw new Error('SQL_LITERAL_NUL');
  return "'" + v.replace(/'/g, "''") + "'";
}
export function jsonLit(v: unknown): string { return v === null || v === undefined ? 'NULL' : lit(JSON.stringify(v)) + '::jsonb'; }

interface Pending { n: number; resolve: (out: string) => void; reject: (e: Error) => void; timer: unknown; }

export interface SessionOptions { psql: string; url: string; label: string; timeoutMs?: number; log?: (line: string) => void; }

export class PgSession {
  readonly label: string;
  private readonly child: ChildProcess;
  private buf = '';
  private seq = 0;
  private pending: Pending | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private dead: string | null = null;
  private readonly timeoutMs: number;
  private readonly log: (line: string) => void;
  stderr = '';

  private constructor(o: SessionOptions) {
    this.label = o.label;
    this.timeoutMs = o.timeoutMs ?? 30000;
    this.log = o.log ?? ((): void => undefined);
    const psql = assertPsqlPath(o.psql);
    const url = assertDisposableUrl(o.url).toString();
    this.child = spawn(psql, ['-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=0', '-d', url], { env: psqlEnv(psql), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (d: string) => { this.buf += d; this.pump(); });
    this.child.stderr.on('data', (d: string) => { this.stderr += d; if (this.stderr.length > 20000) this.stderr = this.stderr.slice(-10000); });
    this.child.stdin.on('error', () => this.fail('stdin closed'));
    this.child.on('exit', (code: number | null, sig: string | null) => this.fail('psql exited code=' + code + ' signal=' + sig));
    this.child.on('error', (e: unknown) => this.fail('spawn error ' + String(e)));
  }

  static async open(o: SessionOptions): Promise<PgSession> {
    const s = new PgSession(o);
    await s.exec("SET lc_messages TO 'C'");
    await s.exec('SET application_name TO ' + lit('km_e_' + o.label.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40)));
    return s;
  }

  get alive(): boolean { return this.dead === null; }
  get pid(): number | undefined { return this.child.pid; }

  private fail(why: string): void {
    if (this.dead !== null) return;
    this.dead = why;
    const p = this.pending; this.pending = null;
    if (p) { clearTimeout(p.timer); p.reject(new SessionLostError(this.label + ': ' + why)); }
  }

  private pump(): void {
    const p = this.pending; if (!p) return;
    const re = new RegExp('(?:^|\\n)__KMS_' + p.n + '__ (\\S+) (\\S+)\\r?\\n');
    const m = re.exec(this.buf);
    if (!m) return;
    const upto = this.buf.slice(0, m.index + m[0].length);
    this.buf = this.buf.slice(m.index + m[0].length);
    this.pending = null; clearTimeout(p.timer);
    const err = m[1] === 'true', state = m[2] ?? '';
    const ke = upto.indexOf('__KME_' + p.n + '__ ');
    const body = (ke >= 0 ? upto.slice(0, ke) : upto).replace(/\r/g, '');
    const msg = ke >= 0 ? upto.slice(ke + ('__KME_' + p.n + '__ ').length, m.index).replace(/\r/g, '').trim() : '';
    if (err) p.reject(new PgError(state, msg)); else p.resolve(body);
  }

  /** raw single statement; NOT serialised (use exec/rows/exclusive) */
  private raw(sql: string): Promise<string> {
    if (this.dead !== null) return Promise.reject(new SessionLostError(this.label + ': ' + this.dead));
    if (/;\s*$/.test(sql)) sql = sql.replace(/;\s*$/, '');
    const n = ++this.seq;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => { this.log('[' + this.label + '] timeout #' + n); this.kill('timeout'); }, this.timeoutMs);
      this.pending = { n, resolve, reject, timer };
      this.child.stdin.write(sql + ';\n\\echo __KME_' + n + '__ :LAST_ERROR_MESSAGE\n\\echo __KMS_' + n + '__ :ERROR :SQLSTATE\n');
    });
  }
  /** result rows as parsed JSON values, NOT validated (callers validate: rowsAs). */
  private rawJson(sql: string): Promise<unknown[]> {
    return this.raw('WITH km_rows_ AS (' + sql + ') SELECT coalesce(json_agg(km_rows_), \'[]\'::json) FROM km_rows_').then((out) => {
      // json_agg separates elements with ", \n " (raw newlines BETWEEN elements, never inside a JSON string): parse the
      // whole body, not one line.
      const line = out.trim() || '[]';
      const v: unknown = JSON.parse(line);
      if (!Array.isArray(v)) throw new Error('PG_ROWS_NOT_ARRAY');
      const arr: unknown[] = v;
      return arr;
    });
  }
  /** UNCHECKED legacy surface: the row type is asserted, not verified. New code uses rowsAs(sql, validator). */
  private rawRows<T>(sql: string): Promise<T[]> { return this.rawJson(sql).then((v) => v as T[]); }
  private rawRowsAs<T>(sql: string, check: RowCheck<T>): Promise<T[]> { return this.rawJson(sql).then((v) => v.map((x, i) => check(x, i))); }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.then(() => undefined, () => undefined);
    return run;
  }

  exec(sql: string): Promise<void> { return this.serial(() => this.raw(sql).then(() => undefined)); }
  /** UNCHECKED row type (legacy surface, see rawRows). Prefer rowsAs. */
  rows<T>(sql: string): Promise<T[]> { return this.serial(() => this.rawRows<T>(sql)); }
  /** rows validated one by one at run time by `check` (throws on the first invalid row; nothing is cast). */
  rowsAs<T>(sql: string, check: RowCheck<T>): Promise<T[]> { return this.serial(() => this.rawRowsAs(sql, check)); }
  /** exclusive use of the session for several statements (a transaction). Serialises ONLY: it sends no BEGIN and sets
   *  no isolation level; the callback owns the transaction statements. For a consistent read use snapshot(). */
  exclusive<T>(fn: (c: RawConn) => Promise<T>): Promise<T> {
    const c: RawConn = { exec: (s) => this.raw(s).then(() => undefined), rows: <R>(s: string) => this.rawRows<R>(s), rowsAs: <R>(s: string, k: RowCheck<R>) => this.rawRowsAs(s, k), session: this };
    return this.serial(() => fn(c));
  }
  /** One consistent read snapshot: exclusive hold + BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY ... COMMIT
   *  (ROLLBACK on any failure). See withSnapshot. */
  snapshot<T>(fn: (c: SnapshotConn) => Promise<T>): Promise<T> { return withSnapshot(this, fn); }

  /** hard kill (TerminateProcess on Windows); the server rolls back any open transaction of this connection */
  kill(why: string): void {
    try { this.child.kill('SIGKILL'); } catch { /* already gone */ }
    this.fail('killed: ' + why);
  }
  async close(): Promise<void> {
    if (this.dead !== null) return;
    await this.serial(async () => {
      try { this.child.stdin.write('\\q\n'); this.child.stdin.end(); } catch { /* ignore */ }
    });
    await new Promise<void>((res) => { if (this.dead !== null) { res(); return; } this.child.on('exit', () => res()); setTimeout(() => { this.kill('close timeout'); res(); }, 5000); });
  }
}

/** Run-time row validator: returns the typed row or throws (see row_validate.ts). */
export type RowCheck<T> = (value: unknown, index: number) => T;

export interface RawConn {
  exec(sql: string): Promise<void>;
  /** UNCHECKED row type (legacy surface). */
  rows<R>(sql: string): Promise<R[]>;
  /** validated rows (optional so that existing test doubles stay valid; withSnapshot falls back to rows + check). */
  rowsAs?<R>(sql: string, check: RowCheck<R>): Promise<R[]>;
  readonly session: PgSession;
}

// ------------------------------------------------------------------------------------------- consistent read snapshot
// P2-INTEGRATION-02 (agent B). Why REPEATABLE READ READ ONLY in one explicit transaction (and not exclusive() alone):
//   * exclusive() only serialises this client's statements; every statement still takes its own READ COMMITTED snapshot,
//     so a commit by another backend between two reads is visible to the second read (Codex snapshot-probe P1).
//   * REPEATABLE READ takes ONE snapshot at the first statement of the transaction and uses it for every later statement
//     of that transaction, so the PO header, lines, warehouses, SKU masters, templates and the version digest all come
//     from the same committed state. READ ONLY makes the server refuse any write (SQLSTATE 25006) inside it.
//   * A single-statement snapshot (one SELECT returning all tables) would also be consistent, but the reader needs
//     several statements (per-table header + rows + version) and evidence of the snapshot (pg_current_snapshot); the
//     explicit transaction keeps them separate yet consistent, and can be verified (probe row below).
//   * SERIALIZABLE is not needed: the transaction only reads; no write skew is possible inside it.
export const SNAPSHOT_BEGIN_SQL = 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';
const SNAPSHOT_PROBE_SQL = "SELECT current_setting('transaction_isolation') AS iso, current_setting('transaction_read_only') AS ro," +
  ' pg_current_snapshot()::text AS snap, pg_current_xact_id_if_assigned()::text AS xid, pg_backend_pid() AS pid';

export class SnapshotError extends Error {
  readonly code: string;
  constructor(code: string, detail: string) { super(code + ': ' + detail); this.code = code; }
}
export interface SnapshotInfo {
  readonly isolation: 'repeatable read';
  readonly read_only: true;
  /** pg_current_snapshot() at the first statement (xmin:xmax:xip list): the snapshot every later read used */
  readonly snapshot: string;
  readonly backend_pid: number;
}
export interface SnapshotConn {
  /** UNCHECKED row type (legacy surface). */
  rows<R>(sql: string): Promise<R[]>;
  rowsAs<R>(sql: string, check: RowCheck<R>): Promise<R[]>;
  readonly info: SnapshotInfo;
}
/** Anything that can lend its session exclusively (PgSession, or a test wrapper around one). */
export interface ExclusiveCapable { exclusive<T>(fn: (c: RawConn) => Promise<T>): Promise<T>; }

interface ProbeRow { iso: string; ro: string; snap: string; xid: string | null; pid: number; }
function checkProbe(v: unknown): ProbeRow {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new SnapshotError('SNAPSHOT_PROBE_INVALID', 'not an object');
  const o = v as Record<string, unknown>;
  const iso = o['iso'], ro = o['ro'], snap = o['snap'], xid = o['xid'], pid = o['pid'];
  if (typeof iso !== 'string' || typeof ro !== 'string' || typeof snap !== 'string' || !(xid === null || typeof xid === 'string') || typeof pid !== 'number' || !Number.isInteger(pid)) {
    throw new SnapshotError('SNAPSHOT_PROBE_INVALID', JSON.stringify(o).slice(0, 200));
  }
  return { iso, ro, snap, xid, pid };
}

/**
 * Runs fn inside ONE explicit read-only REPEATABLE READ transaction on ONE session:
 *   exclusive hold -> BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY -> probe (isolation / read_only / snapshot / no xid
 *   assigned; refuses SNAPSHOT_ISOLATION_NOT_ESTABLISHED otherwise) -> fn(conn) -> COMMIT; any failure -> ROLLBACK.
 * The probe is the first statement, so it fixes the snapshot that every statement of fn sees.
 */
export async function withSnapshot<T>(s: ExclusiveCapable, fn: (c: SnapshotConn) => Promise<T>): Promise<T> {
  if (!s || typeof s.exclusive !== 'function') throw new SnapshotError('SNAPSHOT_UNSUPPORTED', 'session has no exclusive()');
  return s.exclusive(async (c) => {
    if (!c || typeof c.exec !== 'function' || typeof c.rows !== 'function') throw new SnapshotError('SNAPSHOT_UNSUPPORTED', 'connection lacks exec / rows');
    const rowsAs = <R>(sql: string, k: RowCheck<R>): Promise<R[]> => (typeof c.rowsAs === 'function' ? c.rowsAs(sql, k) : c.rows<unknown>(sql).then((v) => v.map((x, i) => k(x, i))));
    await c.exec(SNAPSHOT_BEGIN_SQL);
    let committed = false;
    try {
      const probe = await rowsAs(SNAPSHOT_PROBE_SQL, checkProbe);
      const p = probe[0];
      if (probe.length !== 1 || !p) throw new SnapshotError('SNAPSHOT_PROBE_INVALID', 'rows ' + probe.length);
      if (p.iso !== 'repeatable read' || p.ro !== 'on' || p.xid !== null) throw new SnapshotError('SNAPSHOT_ISOLATION_NOT_ESTABLISHED', JSON.stringify(p));
      const info: SnapshotInfo = Object.freeze({ isolation: 'repeatable read', read_only: true, snapshot: p.snap, backend_pid: p.pid });
      const out = await fn({ rows: <R>(sql: string) => c.rows<R>(sql), rowsAs, info });
      committed = true;
      await c.exec('COMMIT');
      return out;
    } catch (e) {
      if (!committed && !(e instanceof SessionLostError)) { try { await c.exec('ROLLBACK'); } catch { /* session gone: the server rolls back */ } }
      throw e;
    }
  });
}

/** Re-opens a session when the previous one died (kill / timeout / server restart). */
export class SessionProvider {
  private cur: PgSession | null = null;
  private opening: Promise<PgSession> | null = null;
  private n = 0;
  private readonly o: SessionOptions;
  constructor(o: SessionOptions) { this.o = o; assertDisposableUrl(o.url); assertPsqlPath(o.psql); }
  async get(): Promise<PgSession> {
    if (this.cur && this.cur.alive) return this.cur;
    if (!this.opening) {
      this.n++;
      this.opening = PgSession.open({ ...this.o, label: this.o.label + '#' + this.n }).then((s) => { this.cur = s; this.opening = null; return s; }, (e: unknown) => { this.opening = null; throw e; });
    }
    return this.opening;
  }
  current(): PgSession | null { return this.cur; }
  async close(): Promise<void> { if (this.cur) await this.cur.close(); this.cur = null; }
}
