'use strict';
// path-guard.cjs (agent B, P2-PG-SAFETY, 2026-12-18) - shared path checks for every phase2-local deletion path.
// Used by tools/pg/pg-disposable.cjs (run dirs) and tools/pg/own-test-dir.cjs (artifact / sink dirs).
//
// What a caller gets from these checks (and nothing more):
// - rawPathOk: the RAW argument is absolute, not UNC / device (\\?\, \\.\, //), and has no '.' or '..' segment
//   (checked before any path.resolve, so an escape cannot be normalised away);
// - canonicalDir: the path exists, lstat says directory and NOT a symbolic link / junction, and realpath of the path
//   equals the path itself (case-insensitive on win32) - so no component anywhere in the chain is a link;
// - assertNoLinksInside: an lstat walk (never following links) of a tree that is about to be deleted refuses on the
//   first symbolic link / junction found, so a recursive delete cannot leave the tree.
// A reparse point that Node's lstat does not report as a link (cloud placeholder, dedup) is NOT detected here;
// realpath equality still catches any that redirect a path.
const path = require('node:path');

class GuardError extends Error {
  constructor(code, detail) { super(code + (detail ? ' ' + detail : '')); this.code = code; this.detail = detail || ''; }
}

function makeGuard(fs, platform) {
  const win = (platform || process.platform) === 'win32';
  const P = win ? path.win32 : path.posix;
  const realpath = (p) => (fs.realpathSync.native || fs.realpathSync)(p);

  function norm(p) {
    let s = P.resolve(p);
    const root = P.parse(s).root;
    while (s.length > root.length && /[\\/]$/.test(s)) s = s.slice(0, -1);
    return win ? s.toLowerCase() : s;
  }
  function samePath(a, b) { return norm(a) === norm(b); }
  function isDriveRoot(p) { const r = P.resolve(p); return norm(r) === norm(P.parse(r).root); }

  /** Raw-argument checks; returns the resolved path. prefix is the error-code prefix (ROOT / RUN / OWN_DIR / BASE). */
  function rawPathOk(raw, prefix) {
    if (typeof raw !== 'string' || raw === '') throw new GuardError(prefix + '_NOT_GIVEN');
    if (/^[\\/]{2}/.test(raw) || /^[\\/]{2}[?.][\\/]/.test(raw)) throw new GuardError('PATH_UNC', raw);
    if (!P.isAbsolute(raw) || (win && !/^[A-Za-z]:[\\/]/.test(raw))) throw new GuardError(prefix + '_NOT_ABSOLUTE', raw);
    if (raw.split(/[\\/]+/).some((s) => s === '..' || s === '.')) throw new GuardError('PATH_DOT_SEGMENT', raw);
    if (raw.includes(String.fromCharCode(0))) throw new GuardError('PATH_NUL', raw);
    return P.resolve(raw);
  }

  function lstatOrNull(p) {
    try { return fs.lstatSync(p, { bigint: true }); } catch (e) { if (e && e.code === 'ENOENT') return null; throw e; }
  }

  /** Existing directory, not a link, realpath == path. Returns the bigint lstat. */
  function canonicalDir(p, prefix) {
    const st = lstatOrNull(p);
    if (!st) throw new GuardError(prefix + '_MISSING', p);
    if (st.isSymbolicLink()) throw new GuardError(prefix + '_IS_LINK', p);
    if (!st.isDirectory()) throw new GuardError(prefix + '_NOT_DIR', p);
    let real;
    try { real = realpath(p); } catch (e) { throw new GuardError(prefix + '_REALPATH_FAILED', p + ' ' + String(e && e.code)); }
    if (!samePath(real, p)) throw new GuardError(prefix + '_NOT_CANONICAL', p + ' -> ' + real);
    return st;
  }

  /** Regular file, not a link. Returns the bigint lstat. */
  function plainFile(p, prefix) {
    const st = lstatOrNull(p);
    if (!st) throw new GuardError(prefix + '_MISSING', p);
    if (st.isSymbolicLink()) throw new GuardError(prefix + '_IS_LINK', p);
    if (!st.isFile()) throw new GuardError(prefix + '_NOT_FILE', p);
    return st;
  }

  /** lstat walk; refuses on the first link. maxEntries bounds the walk. */
  function assertNoLinksInside(dir, maxEntries) {
    const limit = maxEntries || 200000;
    const stack = [dir];
    let n = 0;
    while (stack.length) {
      const d = stack.pop();
      for (const name of fs.readdirSync(d)) {
        if (++n > limit) throw new GuardError('TREE_TOO_LARGE', dir);
        const p = P.join(d, name);
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink()) throw new GuardError('TREE_CONTAINS_LINK', p);
        if (st.isDirectory()) stack.push(p);
      }
    }
    return n;
  }

  function sameIdentity(a, b) {
    return a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;
  }

  return { P, win, norm, samePath, isDriveRoot, rawPathOk, lstatOrNull, canonicalDir, plainFile, assertNoLinksInside, sameIdentity, realpath };
}

module.exports = { GuardError, makeGuard };
