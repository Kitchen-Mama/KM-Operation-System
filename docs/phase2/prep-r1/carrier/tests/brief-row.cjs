'use strict';
// Task-inbox validation for this room only: loads the branch's task brief data in a vm context (no browser, no storage)
// and confirms P2A-CARRIER-FINAL is a valid review handoff with final acceptance still unchecked.
// Usage: node --require <no-io-guard> tests/brief-row.cjs <label>
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const web = path.resolve(root, '../../../system-handbook/web');
const label = process.argv[2] || 'dev';
if (!/^[a-z0-9-]{1,24}$/.test(label)) throw Error('BAD_LABEL');
const x = vm.createContext({ console: { log() {} } });
const run = f => vm.runInContext(fs.readFileSync(path.join(web, f), 'utf8'), x);
['data/sku-roadmap.js', 'data/tasks.js', 'task-model.js'].forEach(run);
const before = JSON.parse(JSON.stringify(x.KMTaskCatalog.tasks));
['data/phase2-room-a.js', 'data/phase2-room-b.js', 'data/phase2-room-c.js', 'phase2-room-inbox.js'].forEach(run);
const c = x.KMTaskCatalog, m = x.KMTaskModel;
const t = c.tasks.find(z => z.id === 'P2A-CARRIER-FINAL');
const pack = x.KMPhase2Rooms.a;
const checks = {
  noInboxErrors: c.delegatedPreparation.errors.length === 0,
  hierarchyValid: m.validateHierarchy(c) && m.validateRoadmap(c),
  taskPresent: !!t,
  statusReview: t && t.status === 'review',
  workStepDone: t && t.steps[0].done === true,
  finalAcceptanceUnchecked: t && t.steps[1].done === false,
  handoffNotAcknowledged: t && t.handoff && t.handoff.acknowledged === false,
  evidencePath: t && t.handoff.evidence === 'docs/phase2/prep-r1/carrier/REPORT.md' && fs.existsSync(path.resolve(web, '../../..', t.handoff.evidence)),
  noAcceptanceFlags: pack.tasks.every(z => z.ownerAccepted !== true && z.codexAccepted !== true && !('technicalReview' in z)),
  revisionChanged: pack.revision !== 'a0',
  otherRoomsUntouched: ['P2B-ROUTES', 'P2C-EVENTS-SIX-COLUMNS'].every(id => (c.tasks.find(z => z.id === id) || {}).status === 'ready'),
  originalsPreserved: before.every(o => JSON.stringify(o) === JSON.stringify(c.tasks.find(z => z.id === o.id))),
};
const out = { label, checks, passed: Object.values(checks).filter(Boolean).length, total: Object.keys(checks).length, revision: pack.revision, guardEvents: globalThis.__KM_OFFLINE_IO_EVENTS().length };
fs.writeFileSync(path.join(root, 'evidence/brief-row-' + label + '.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
if (out.passed !== out.total) process.exitCode = 1;
