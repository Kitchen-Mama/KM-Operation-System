'use strict';
// Seals this candidate: scans every member (secrets, private paths, binaries, symlinks), then writes MANIFEST.json
// with size + SHA256 of the LF bytes of every file in docs/phase2/prep-r1/carrier (except MANIFEST.json itself)
// and of the room-a task data file. Refuses to seal on any hit.
// Usage: node --require <no-io-guard> tools/seal.cjs
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const repo = path.resolve(root, '../../../..');
const EXTERNAL = ['docs/system-handbook/web/data/phase2-room-a.js'];

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) throw Error('SYMLINK ' + p);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const files = walk(root, []).filter(p => path.basename(p) !== 'MANIFEST.json').map(p => path.relative(repo, p).split(path.sep).join('/'))
  .concat(EXTERNAL).sort();

const PATTERNS = [
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['url', /\bhttps?:\/\//i],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['api-key', /\b(sk|pk|rk)_[A-Za-z0-9]{16,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}/],
  ['codex-attachments', /\.codex[\\/]+attachments/i],
  ['absolute-user-path', /[A-Za-z]:[\\/]+Users[\\/]/i],
  ['env-file', /(^|[\\/\s])\.e[n]v(\.|\b)/],
];
const hits = [];
const members = files.map(rel => {
  const b = fs.readFileSync(path.join(repo, rel));
  if (b.includes(0)) hits.push({ rel, kind: 'binary' });
  if (/\.(xlsx|png|jpg|jpeg|pdf|zip)$/i.test(rel)) hits.push({ rel, kind: 'binary-extension' });
  const t = b.toString('utf8');
  if (t.includes('\r')) hits.push({ rel, kind: 'crlf' });
  for (const [kind, re] of PATTERNS) if (re.test(t)) hits.push({ rel, kind });
  return { path: rel, bytes: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') };
});
if (hits.length) { console.log(JSON.stringify({ sealed: false, hits })); process.exitCode = 1; return; }
const manifest = {
  package: 'phase2-prep-r1/carrier',
  task: 'P2A-CARRIER-FINAL',
  status: 'DESIGN_CANDIDATE_FOR_OWNER_CODEX_REVIEW_NOT_ACCEPTED',
  branch: 'claude/p2-carrier-r1',
  base: 'f99e251db414b1808746f37a2820ad33722b4d6d',
  hashBasis: 'sha256 of the LF working-tree bytes (equal to the committed blob content)',
  count: members.length,
  scan: { patterns: PATTERNS.map(p => p[0]).concat(['binary', 'binary-extension', 'crlf', 'symlink']), hits: 0 },
  guardEvents: globalThis.__KM_OFFLINE_IO_EVENTS().length,
  members,
};
const text = JSON.stringify(manifest, null, 2) + '\n';
fs.writeFileSync(path.join(root, 'MANIFEST.json'), text);
console.log(JSON.stringify({ sealed: true, count: members.length, manifestSha256: crypto.createHash('sha256').update(text).digest('hex') }));
