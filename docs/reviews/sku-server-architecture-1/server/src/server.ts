// Socket binding. Importing this module opens nothing: startServer() must be called explicitly (scripts/start.ts),
// and that script refuses to run without the explicit Dev-start approval flag (A6). Binds 127.0.0.1 only and takes
// the first free port in the configured range (55910-55919).
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

export type Handler = (req: Request, meta: { bodyBytesOnGet?: number }) => Promise<Response>;
const MAX_BODY = 4096;

function readBody(req: IncomingMessage): Promise<Uint8Array | null> {
  return new Promise(resolve => {
    const chunks: Uint8Array[] = []; let n = 0; let over = false;
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { over = true; req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (over) { resolve(null); return; } const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } resolve(out); });
    req.on('error', () => resolve(null));
  });
}

/** Internal HTTP adapter, exported for socket-free boundary tests; not an API route. */
export async function bridge(handler: Handler, port: number, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody(req);
  if (body === null) { res.statusCode = 413; res.setHeader('Content-Type', 'application/json'); res.end('{"ok":false,"code":"BODY_TOO_LARGE"}'); return; }
  const h = new Headers();
  for (const [k, v] of Object.entries(req.headers)) { if (typeof v === 'string') h.set(k, v); else if (Array.isArray(v)) h.set(k, v.join(', ')); }
  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && body.length > 0;
  const r = await handler(new Request('http://127.0.0.1:' + port + (req.url ?? '/'), { method, headers: h, ...(hasBody ? { body: new TextDecoder().decode(body) } : {}) }),
    { bodyBytesOnGet: method === 'GET' ? body.length : 0 });
  res.statusCode = r.status;
  r.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(method === 'HEAD' || r.status === 204 ? undefined : new Uint8Array(await r.arrayBuffer()));
}

/** CONNECT-1: the pure port precondition (no socket). Tested directly, so a regression can never make a test open a socket
 *  (first CONNECT-1 mutant run: removing the check inline let ST13 bind real ports - evidence/first-run/SV55-INCIDENT.md). */
export function assertExactPort(port: number): void {
  if (!(Number.isInteger(port) && port >= 55910 && port <= 55919)) throw new Error('PORT_OUT_OF_RANGE');
}
/** CONNECT-1: bind EXACTLY one port on 127.0.0.1 (the OAuth redirect allowlist names it). Busy -> PORT_IN_USE, no fallback. */
export async function startServerExact(handler: Handler, port: number): Promise<{ url: string; port: number; close: () => Promise<void> }> {
  assertExactPort(port);
  const srv = createServer((req, res) => { bridge(handler, port, req, res).catch(() => { res.statusCode = 500; res.end('{"ok":false,"code":"INTERNAL_ERROR"}'); }); });
  const ok = await new Promise<boolean>(resolve => { srv.once('error', () => resolve(false)); srv.listen(port, '127.0.0.1', () => resolve(true)); });
  if (!ok) throw new Error('PORT_IN_USE');
  srv.removeAllListeners('error');
  return { url: 'http://127.0.0.1:' + port + '/', port, close: () => new Promise(r => srv.close(() => r())) };
}

export async function startServer(handler: Handler, range: readonly [number, number]): Promise<{ url: string; port: number; close: () => Promise<void> }> {
  for (let port = range[0]; port <= range[1]; port++) {
    const srv = createServer((req, res) => { bridge(handler, port, req, res).catch(() => { res.statusCode = 500; res.end('{"ok":false,"code":"INTERNAL_ERROR"}'); }); });
    const ok = await new Promise<boolean>(resolve => {
      srv.once('error', e => resolve(e.code === 'EADDRINUSE' ? false : false));
      srv.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (ok) {
      srv.removeAllListeners('error');
      return { url: 'http://127.0.0.1:' + port + '/', port, close: () => new Promise(r => srv.close(() => r())) };
    }
  }
  throw new Error('NO_FREE_PORT_IN_RANGE');
}
