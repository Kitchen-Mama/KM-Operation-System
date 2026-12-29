// Full API Dev start (SKU-DEV-MVP-CANDIDATE-1) — NOT executed in this candidate. Needs separate named Owner approvals (local Server,
// browser, Google / Dev Auth sign-in, Dev API read). usage (only after approval, from an EXECUTION COPY of this pack's server/ folder,
// never from a sealed pack: .run/server.pid is written to the current working directory; pinned Node v24.22.3):
//   node scripts/start.ts --approved-dev-start
//   env (names only): KM_DEV_SUPABASE_URL=https://reviewonlyprojectabc.supabase.co, KM_DEV_SUPABASE_PUBLISHABLE_KEY,
//        KM_DEV_PORT=55910, KM_DEV_ALLOWED_ORIGINS=http://127.0.0.1:55910, KM_DEV_START_APPROVAL_REF
// ONE origin (http://127.0.0.1:55910) serves the entry page, /auth/callback, /entry/dev-config.js, the static allowlist and /api.
// The whole sequence lives in src/full-api-compose.ts (runFullApiStart): target pin first (exact Dev project and 55910, no other
// port, no default), then config, bundle, composition (SKU source maxAttempts = 1), then runOwnedStart, which owns the listener after
// the bind and closes it if the PID record, the started log or the announce fails. Busy port -> refuses; never another port, never
// kills a process. .run/server.pid is removed only if it still holds exactly this run's record and the close was confirmed.
// Tests never import this file (it runs main() on import); they test src/full-api-compose.ts and src/full-api-start.ts with fakes.
import { writeFileSync, mkdirSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createLogger } from '../src/redact.ts';
import { startServerExact } from '../src/server.ts';
import { runFullApiStart } from '../src/full-api-compose.ts';

const PACK = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PID_FILE = '.run/server.pid';

async function main(): Promise<void> {
  const logger = createLogger(line => console.log(line));
  const r = await runFullApiStart({
    argv: process.argv, env: process.env, logger, pid: process.pid,
    reader: { text: (rel: string) => readFileSync(join(PACK, rel), 'utf8'), bytes: (rel: string) => existsSync(join(PACK, rel)) ? readFileSync(join(PACK, rel)) : null },
    readSdkLockSha: () => {
      const lockFile = join(PACK, 'frontend', 'vendor', 'SDK-LOCK.json');
      if (!existsSync(lockFile)) return null;
      try { const j = JSON.parse(readFileSync(lockFile, 'utf8')) as { sha256?: unknown }; return typeof j.sha256 === 'string' ? j.sha256 : null; } catch { return null; }
    },
    sha256: b => createHash('sha256').update(b).digest('hex'),
    principalFetch: (u, i) => fetch(u, i),
    sourceFetch: (u, i) => fetch(u, i),
    binder: (h, port) => startServerExact((req, m) => h(req, m), port),
    pidWriter: rec => { mkdirSync('.run', { recursive: true }); writeFileSync(PID_FILE, JSON.stringify(rec)); },
    pidRemover: rec => { if (existsSync(PID_FILE) && readFileSync(PID_FILE, 'utf8') === JSON.stringify(rec)) { unlinkSync(PID_FILE); return true; } return false; },
    announce: (s, sdk) => {
      console.log('URL ' + s.url + '  (SDK ' + sdk + ')');
      const stop = () => { s.close().then(() => { process.exitCode = 0; }); };
      process.on('SIGINT', stop); process.on('SIGTERM', stop);
    },
  });
  if (r.exitCode !== 0) {
    console.error('REFUSED: ' + r.code + ' release=' + r.release + (r.pidRecord ? ' pidRecord=' + r.pidRecord : '') + ': ' + r.errors.join('; '));
    process.exitCode = 2;
  }
}
main().catch(() => { console.error('START_FAILED (before any bind)'); process.exitCode = 1; });
