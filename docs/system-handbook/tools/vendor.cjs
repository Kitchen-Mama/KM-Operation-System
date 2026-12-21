const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const target = path.join(root, 'web/vendor');
fs.mkdirSync(target, {recursive: true});
const entries = [
  ['cytoscape', 'dist/cytoscape.min.js', 'cytoscape.min.js', 'LICENSE'],
  ['lucide', 'dist/umd/lucide.min.js', 'lucide.min.js', 'LICENSE']
];
const manifest = [];
for (const [name, source, destination, license] of entries) {
  const packageRoot = path.join(root, 'node_modules', name);
  const metadata = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const bytes = fs.readFileSync(path.join(packageRoot, source));
  fs.writeFileSync(path.join(target, destination), bytes);
  fs.copyFileSync(path.join(packageRoot, license), path.join(target, name + '-LICENSE'));
  manifest.push({name, version: metadata.version, file: destination,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'), license: metadata.license});
}
fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest));
