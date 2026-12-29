// Dev stop — stops ONLY the process recorded by scripts/start.ts in .run/server.pid. NOT executed this round.
// usage: node scripts/stop.ts
import { existsSync, readFileSync, unlinkSync } from 'node:fs';

const PID_FILE = '.run/server.pid';
if (!existsSync(PID_FILE)) { console.log('NOTHING_TO_STOP'); }
else {
  const rec = JSON.parse(readFileSync(PID_FILE, 'utf8')) as { pid?: unknown; port?: unknown };
  if (typeof rec.pid !== 'number' || !Number.isInteger(rec.pid) || rec.pid <= 0) { console.error('PID_FILE_INVALID'); process.exitCode = 1; }
  else {
    try { process.kill(rec.pid, 'SIGTERM'); console.log('STOPPED pid=' + rec.pid + ' port=' + String(rec.port)); }
    catch { console.log('NOT_RUNNING pid=' + rec.pid); }
    unlinkSync(PID_FILE);
  }
}
