'use strict';
// server-path.cjs (round g, lane A1) - ONE decoder for a filesystem path that PostgreSQL hands back as raw bytes.
//
// PostgreSQL on Windows keeps DataDir in the ANSI code page (ACP; CP950 / Big5 on this zh-TW machine). It writes it
// that way into postmaster.pid AND returns it that way from current_setting('data_directory') even on a UTF8 database
// (no conversion, no validation), so a UTF-8-only read garbles every non-ASCII path and convert_to(..., 'UTF8') errors.
//
// Used by tools/pg/pg-disposable.cjs (pidfile data line, stop guard) and by suites that compare the server's
// data_directory with their marker (replay/ship_replay.cjs PREFLIGHT + disposable proof). The rules are the launcher's
// round-f rules, unchanged:
// - decode with a FATAL TextDecoder only (invalid bytes never become U+FFFD), strict UTF-8 first, then the system ACP;
// - a decoding is accepted only if the decoded text is an absolute path equal to the expected path after
//   canonicalisation (samePath: resolve, trailing separators, case-insensitive on win32);
// - ACP unknown, ACP without a decoder, undecodable, empty / NUL, or a different path => no match (the caller refuses).
// Nothing here ever relaxes a comparison to "contains" or falls back to an ASCII path.
const fsReal = require('node:fs');
const { spawnSync } = require('node:child_process');
const { makeGuard } = require('./path-guard.cjs');

// Windows ANSI code page -> WHATWG TextDecoder label (Node 24 full ICU). A code page not listed here is "unknown".
const ACP_LABELS = { 65001: 'utf-8', 950: 'big5', 936: 'gbk', 54936: 'gb18030', 932: 'shift_jis', 949: 'euc-kr', 874: 'windows-874',
  1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255',
  1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258' };

/** Read-only, no admin: `reg query HKLM\SYSTEM\CurrentControlSet\Control\Nls\CodePage /v ACP`. null when unknown. */
function defaultSystemCodePage() {
  if (process.platform !== 'win32') return null; // posix: paths are bytes; only strict UTF-8 is tried
  try {
    const r = spawnSync('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { encoding: 'latin1', windowsHide: true, timeout: 20000 });
    if (r.error || r.status !== 0) return null;
    const m = /\bACP\s+REG_SZ\s+(\d+)/.exec(String(r.stdout));
    return m ? Number(m[1]) : null;
  } catch (e) { return null; }
}

/**
 * bytes: Buffer holding the path exactly as the server produced it. expected: the path it must name.
 * o.samePath(a, b) / o.isAbsolute(p): the caller's canonical comparison (the launcher passes its injected guard);
 * o.systemCodePage(): number | null.
 * Returns { ok, encoding, decoded, tries }. encoding is 'utf-8' or 'cp<acp>/<label>' when ok.
 */
function matchPathBytes(bytes, expected, o) {
  const tries = [];
  let decodedOk = null;
  const attempt = (label, enc) => {
    let s;
    try { s = new TextDecoder(label, { fatal: true }).decode(bytes); } catch (e) { tries.push(enc + ':UNDECODABLE'); return null; }
    s = s.trim();
    if (s === '' || s.includes(String.fromCharCode(0))) { tries.push(enc + ':EMPTY_OR_NUL'); return null; }
    let ok = false;
    try { ok = o.isAbsolute(s) && o.samePath(s, expected); } catch (e) { ok = false; }
    tries.push(enc + ':' + (ok ? 'MATCH' : 'DIFFERENT ' + JSON.stringify(s)));
    if (ok) decodedOk = s;
    return ok ? enc : null;
  };
  const u = attempt('utf-8', 'utf-8');
  if (u) return { ok: true, encoding: u, decoded: decodedOk, tries };
  let acp = null;
  try { acp = o.systemCodePage(); } catch (e) { acp = null; }
  const label = Number.isInteger(acp) ? ACP_LABELS[acp] : undefined;
  if (!Number.isInteger(acp)) tries.push('acp:UNAVAILABLE');
  else if (!label) tries.push('acp:' + acp + ':NO_DECODER');
  else if (label !== 'utf-8') { const a = attempt(label, 'cp' + acp + '/' + label); if (a) return { ok: true, encoding: a, decoded: decodedOk, tries }; }
  return { ok: false, encoding: null, decoded: null, tries };
}

let cachedAcp; // the ACP is a machine setting: query it once per process
/** Same check with the real platform guard and the real ACP (for suites; the launcher passes its injected deps). */
function matchServerDataDir(bytes, expected, opts) {
  const o = opts || {};
  const G = makeGuard(o.fs || fsReal, o.platform || process.platform);
  const scp = o.systemCodePage || (() => { if (cachedAcp === undefined) cachedAcp = defaultSystemCodePage(); return cachedAcp; });
  return matchPathBytes(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || ''), expected, { samePath: G.samePath, isAbsolute: (p) => G.P.isAbsolute(p), systemCodePage: scp });
}

/**
 * Split raw psql -A -t output of `SELECT '<TAG>' || chr(31) || f1 || chr(31) || ... || fN` into N Buffers.
 * The LAST field runs to the end of its line (CR / LF). chr(31), CR and LF never occur inside a Big5 / UTF-8 multi-byte
 * sequence (Big5 trail bytes are 0x40-0x7E / 0xA1-0xFE), so the split cannot cut a character. null when not found.
 */
function splitTaggedRow(buf, tag, nFields) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf || ''), 'utf8');
  const head = Buffer.from(tag + String.fromCharCode(31), 'latin1');
  const at = b.indexOf(head);
  if (at < 0) return null;
  let i = at + head.length;
  let end = i; while (end < b.length && b[end] !== 0x0a && b[end] !== 0x0d) end++;
  const line = b.subarray(i, end);
  const out = []; let s = 0;
  for (let k = 0; k < line.length; k++) if (line[k] === 0x1f) { out.push(line.subarray(s, k)); s = k + 1; }
  out.push(line.subarray(s));
  return out.length === nFields ? out : null;
}

/**
 * SQL expression giving the server's data_directory as HEX of its exact bytes. Why not the raw text: psql's printer
 * runs mbvalidate() over every cell in the client encoding (UTF8) and silently DROPS invalid bytes, so the Big5 path
 * "...Local/<10 Big5 bytes>/..." arrived as "...Local/<d5 ae>/..." (observed round g, P9 on the Chinese root) - a
 * different, still plausible path. convert_to(..., 'UTF8') errors on the same bytes. textsend() returns the text's
 * bytes as bytea without validation (server and client encoding are both UTF8, so pg_server_to_client is a no-op), and
 * encode(..., 'hex') is pure ASCII, which psql cannot alter.
 */
const DATA_DIR_HEX_SQL = "encode(textsend(current_setting('data_directory')), 'hex')";

/** A hex field (Buffer or string) -> Buffer of its bytes; null unless it is non-empty, even-length lower/upper hex. */
function hexField(field) {
  const s = (Buffer.isBuffer(field) ? field.toString('latin1') : String(field == null ? '' : field)).trim();
  if (!s || s.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(s)) return null;
  return Buffer.from(s, 'hex');
}

module.exports = { ACP_LABELS, defaultSystemCodePage, matchPathBytes, matchServerDataDir, splitTaggedRow, DATA_DIR_HEX_SQL, hexField };
