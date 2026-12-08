'use strict';

// Local files only. Never copies into main, changes git, or contacts a service.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const { edits, transform } = require('../specs/candidates/live-po-number-display-20261208/changes.cjs');
const fixtures = require('../specs/candidates/live-po-number-display-20261208/fixtures.json');
const baseline = path.resolve(process.argv[2] || root);
const output = path.join(root, 'output/live-po-number-display-20261208');
const site = path.join(output, 'site');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const manifest = { baselineCommit: '184b81a73b4e41973bb47761136b74469c08b34b', files: [] };
const prepared = Object.keys(edits).map(file => {
    const before = fs.readFileSync(path.join(baseline, file), 'utf8').replace(/\r\n/g, '\n');
    if (hash(before) !== fixtures.baselineSha256[file]) throw new Error('Not the approved clean baseline: ' + file);
    const after = transform(file, before);
    return { file, before, after };
});
// All guards run before any artifact is written. Output always stays in this scope.
for (const { file, before, after } of prepared) {
    const dest = path.join(site, file);
    const original = path.join(output, 'baseline', file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.mkdirSync(path.dirname(original), { recursive: true });
    fs.writeFileSync(dest, after);
    fs.writeFileSync(original, before);
    manifest.files.push({ file, baselineSha256: hash(before), candidateSha256: hash(after), replacements: edits[file].length });
}
const result = spawnSync('git', ['diff', '--no-index', '--', 'baseline', 'site'],
    { cwd: output, encoding: 'utf8', windowsHide: true });
if (result.error || ![0, 1].includes(result.status)) throw result.error || new Error(result.stderr);
const diff = result.stdout.replace(/a\/baseline\//g, 'a/').replace(/b\/site\//g, 'b/');
fs.writeFileSync(path.join(output, 'display.diff'), diff);
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(output, 'committable-files.txt'), Object.keys(edits).concat([
    'assets/tests/live-po-number-display-20261208.test.cjs',
    'assets/tools/build-live-po-number-display-20261208.cjs',
    'assets/specs/candidates/live-po-number-display-20261208/changes.cjs',
    'assets/specs/candidates/live-po-number-display-20261208/fixtures.json',
    'assets/specs/candidates/live-po-number-display-20261208/HANDOFF.txt'
]).join('\n') + '\n');
console.log(JSON.stringify({ site, files: manifest.files }, null, 2));
