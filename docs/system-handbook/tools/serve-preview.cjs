const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../web');
const logo = path.resolve(__dirname, '../../../assets/img/logo_only_red.png');
const port = Number(process.argv[2] || 8091);
const allowed = new Map([
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/typography.css', ['typography.css', 'text/css; charset=utf-8']],
  ['/standards.html', ['standards.html', 'text/html; charset=utf-8']],
  ['/standards.css', ['standards.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/explore.html', ['explore.html', 'text/html; charset=utf-8']],
  ['/explore.css', ['explore.css', 'text/css; charset=utf-8']],
  ['/explore.js', ['explore.js', 'text/javascript; charset=utf-8']],
  ['/universe.css', ['universe.css', 'text/css; charset=utf-8']],
  ['/universe-model.js', ['universe-model.js', 'text/javascript; charset=utf-8']],
  ['/vendor/universe.bundle.js', ['vendor/universe.bundle.js', 'text/javascript; charset=utf-8']],
  ['/model.js', ['model.js', 'text/javascript; charset=utf-8']],
  ['/presentation-sections.js', ['presentation-sections.js', 'text/javascript; charset=utf-8']],
  ['/node-details.js', ['node-details.js', 'text/javascript; charset=utf-8']],
  ['/node-details.css', ['node-details.css', 'text/css; charset=utf-8']],
  ['/data/architecture.js', ['data/architecture.js', 'text/javascript; charset=utf-8']],
  ['/vendor/cytoscape.min.js', ['vendor/cytoscape.min.js', 'text/javascript; charset=utf-8']],
  ['/vendor/lucide.min.js', ['vendor/lucide.min.js', 'text/javascript; charset=utf-8']]
]);
const server = http.createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
  const name = new URL(request.url, 'http://127.0.0.1').pathname;
  const entry = allowed.get(name === '/' ? '/index.html' : name);
  const isLogo = name === '/assets/img/logo_only_red.png';
  if (!entry && !isLogo) { response.writeHead(404).end('Not found'); return; }
  const file = isLogo ? logo : path.join(root, entry[0]);
  if (!fs.existsSync(file)) { response.writeHead(404).end('Not found'); return; }
  response.writeHead(200, {'Content-Type': isLogo ? 'image/png' : entry[1], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  if (request.method === 'HEAD') response.end(); else fs.createReadStream(file).pipe(response);
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log('Local canvas preview http://127.0.0.1:' + port));
process.on('SIGINT', () => server.close(() => process.exit(0)));
