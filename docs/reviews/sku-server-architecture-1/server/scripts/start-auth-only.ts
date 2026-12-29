// SKU-DEV-AUTH-ONLY-2 (C0-R1) / SKU-DEV-AUTH-ONLY-1 Auth-only Dev start — NOT executed in this pack. Requires a named Owner approval
// (A6 for the port, A6-NET-1 for the browser sign-in). usage (only after approval, from this pack's server/ folder, pinned Node v24.22.3):
//   node scripts/start-auth-only.ts --approved-auth-only-start
//   env (names only): KM_DEV_SUPABASE_URL=https://reviewonlyprojectabc.supabase.co, KM_DEV_SUPABASE_PUBLISHABLE_KEY,
//        KM_DEV_PORT=55910, KM_DEV_ALLOWED_ORIGINS=http://127.0.0.1:55910, KM_DEV_START_APPROVAL_REF
// Serves ONLY the sign-in page (src/static-auth-only.ts). No API app, no principal adapter, no SKU source, no upstream call.
// Binds exactly 127.0.0.1:55910 (src/server.ts startServerExact); busy -> refuses, never another port, never kills a process.
// Writes .run/server.pid ({ pid, port }, the scripts/start.ts format) only after a successful bind.
// C0-R1 (AO1-01): everything after the bind (PID record, started log, the URL line, signal handlers) runs INSIDE runAuthOnlyStart,
// which closes this run's own listener if any of it fails, and removes .run/server.pid only if it still holds exactly this run's
// record and the close was confirmed. Nothing runs after runAuthOnlyStart except printing its result.
// Tests never import this file (it runs main() on import); they test src/auth-only-start.ts with fakes.
import { writeFileSync, mkdirSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createLogger } from '../src/redact.ts';
import { startServerExact } from '../src/server.ts';
import { runAuthOnlyStart } from '../src/auth-only-start.ts';

const PACK = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PID_FILE = '.run/server.pid';

async function main(): Promise<void> {
  const logger = createLogger(line => console.log(line));
  const reader = {
    text: (rel: string) => existsSync(join(PACK, rel)) ? readFileSync(join(PACK, rel), 'utf8') : null,
    bytes: (rel: string) => existsSync(join(PACK, rel)) ? readFileSync(join(PACK, rel)) : null,
  };
  const r = await runAuthOnlyStart({
    argv: process.argv, env: process.env, reader, sha256: b => createHash('sha256').update(b).digest('hex'), logger,
    binder: (h, port) => startServerExact((req, m) => h(req, m), port),
    pidWriter: rec => { mkdirSync('.run', { recursive: true }); writeFileSync(PID_FILE, JSON.stringify(rec)); },
    pidRemover: rec => { if (existsSync(PID_FILE) && readFileSync(PID_FILE, 'utf8') === JSON.stringify(rec)) { unlinkSync(PID_FILE); return true; } return false; },
    announce: s => {
      console.log('URL ' + s.url + '  (auth-only)');
      const stop = () => { s.close().then(() => { process.exitCode = 0; }); };
      process.on('SIGINT', stop); process.on('SIGTERM', stop);
    },
    pid: process.pid,
  });
  if (r.exitCode !== 0) { console.error('REFUSED: ' + r.code + ' release=' + r.release + (r.pidRecord ? ' pidRecord=' + r.pidRecord : '') + ': ' + r.errors.join('; ')); process.exitCode = 2; }
}
main().catch(() => { console.error('START_FAILED (before any bind)'); process.exitCode = 1; });
