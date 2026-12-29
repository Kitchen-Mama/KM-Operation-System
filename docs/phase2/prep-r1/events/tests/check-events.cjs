'use strict';
// Pure offline checks for the Room C candidate, including counterexamples.
// usage: node --require <no-io-guard.cjs> tests/check-events.cjs <kickoff package folder> [receipt file]
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), crypto = require('node:crypto');
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const root = path.resolve(__dirname, '..'), pkg = path.resolve(process.argv[2] || '');
const FIELDS = ['owner_role', 'owner_allowed_action', 'owner_company_site_warehouse_scope', 'owner_editable_fields', 'owner_approval', 'owner_sod'];
const STATUS = ['CONFIRMED', 'PROPOSED', 'CONFLICT', 'UNKNOWN', 'NOT_BUSINESS_REVIEW'];
const VERBS = ['Read', 'Add', 'Edit', 'Submit', 'Approve', 'Confirm', 'Cancel', 'Delete', 'Import', 'Retry'];
const SYSTEM_ONLY = new Set(['ACT-SYS-001', 'ACT-SYS-002', 'ACT-SYS-003']);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

function csv(text) {
  const out = []; let row = [], cur = '', q = false; text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); out.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (q) throw Error('CSV_UNCLOSED_QUOTE');
  if (cur || row.length) { row.push(cur); out.push(row); }
  const h = out.shift();
  return out.map(r => { if (r.length !== h.length) throw Error('CSV_WIDTH'); return Object.fromEntries(h.map((k, i) => [k, r[i]])); });
}

// Independent transcription of the Owner role screenshots (rows 4-12, column E). Not imported from the generator.
const OPS = '營運專員', SHIP = '船務', MGR = '營運採購主管', PUR = '採購', FIN = '財務', COO = '營運長', PM = 'PM', ADM = '管理員';
const ALL = [OPS, SHIP, MGR, PUR, FIN, 'CEO', 'CFO', COO, PM, ADM];
const IMAGE = {
  '列4 出貨': { Read: ALL, Edit: [OPS, SHIP, MGR, ADM], Add: [OPS, SHIP, MGR, ADM], Submit: [OPS, SHIP, MGR, ADM] },
  '列5 下單': { Read: ALL, Edit: [MGR, PUR, PM, ADM], Add: [PM, ADM], Submit: [MGR, PUR, ADM] },
  '列6 Campaign Performance': { Read: ALL, Add: [OPS, SHIP, MGR, ADM] },
  '列7 Shipment Center': { Read: ALL, Edit: [SHIP, MGR, ADM] },
  '列8 倉儲系統': { Read: ALL, Edit: [SHIP, MGR, ADM] },
  '列9 Site Inventory': { Read: [ADM], Edit: [OPS, SHIP, MGR, ADM], Add: [OPS, SHIP, MGR, ADM] },
  '列10 SKU Management': { Read: ALL, Edit: [PM, ADM], Add: [PM, ADM] },
  '列11 報價管理': { Read: ALL, Edit: [SHIP, MGR, ADM], Add: [SHIP, MGR, ADM] },
  '列12 Administration': { Read: [ADM], Edit: [ADM], Add: [ADM] },
};
const rolesIn = v => ALL.filter(r => (r === PUR ? v.replaceAll(MGR, '') : v).includes(r));

function validate(rows, cells, sources, expected) {
  const e = new Set(), src = new Set(sources.map(s => s.source_id)), seen = new Set();
  for (const s of sources) if (/共用密碼|shared.?password/i.test(s.source_id) || /cookie|session store/i.test(s.file)) e.add('FORBIDDEN_SOURCE');
  rows.forEach((r, i) => {
    const id = r.event_row_id, x = expected[i];
    if (seen.has(id)) e.add('DUPLICATE_ID'); seen.add(id);
    if (!x || x.event_row_id !== id || x.row_type !== r.row_type) e.add('ID_OR_TYPE_CHANGED');
    else if (x.sha !== r.source_row_sha256) e.add('SOURCE_ROW_HASH');
    if (r.owner_acceptance !== '' || r.codex_acceptance !== '') e.add('AUTO_ACCEPTANCE');
    if (r.allowed_to_apply !== 'FALSE') e.add('AUTO_APPLY');
    if (r.permission_verbs.split(';').filter(Boolean).some(v => !VERBS.includes(v))) e.add('VERB_NOT_LISTED');
    if ((r.compound_event === 'YES') !== (r.compound_note !== '')) e.add('COMPOUND_WITHOUT_NOTE');
    for (const f of FIELDS) {
      const v = r[f], st = r[f + '__status'], ss = (r[f + '__sources'] || '').split(';').filter(Boolean), qs = (r[f + '__questions'] || '').split(';').filter(Boolean);
      if (!v || !v.trim()) e.add('SILENT_BLANK');
      if (!STATUS.includes(st)) e.add('BAD_STATUS');
      if (!r[f + '__reason'] || !r[f + '__confidence']) e.add('NO_REASON');
      if (!ss.length || ss.some(s => !src.has(s))) e.add('BAD_SOURCE');
      if (st === 'CONFLICT' && !qs.length) e.add('CONFLICT_WITHOUT_QUESTION');
      if (st === 'CONFLICT' && ss.length < 2) e.add('CONFLICT_ONE_SIDED');
      if (st === 'UNKNOWN' && !v.includes('待定')) e.add('UNKNOWN_CONVERTED');
      if (st === 'CONFIRMED' && !ss.some(s => /^(IMG|OD|BR)-/.test(s))) e.add('CONFIRMED_WITHOUT_OWNER_SOURCE');
      if (r.row_type !== 'ACTION' && st !== 'NOT_BUSINESS_REVIEW') e.add('CONTROL_FORCE_FILLED');
      if (r.row_type === 'ACTION' && st === 'NOT_BUSINESS_REVIEW' && !SYSTEM_ONLY.has(id)) e.add('ACTION_SKIPPED');
      if (/^[=+\-@\t]/.test(v)) e.add('FORMULA_INJECTION');
    }
    if (r.row_type !== 'ACTION' || SYSTEM_ONLY.has(id)) return;
    const verbs = r.permission_verbs.split(';').filter(Boolean), role = r.owner_role, act = r.owner_allowed_action;
    for (const v of verbs) if (!act.includes(v + '：')) e.add('VERB_NOT_SHOWN');
    if (r.operations_without_source_verb && verbs.length && !act.includes('來源沒有這個動詞')) e.add('EXTRA_OPERATION_HIDDEN');
    if (/不需核准/.test(r.owner_approval.replaceAll('不等於不需核准', ''))) e.add('BLANK_TO_NO_APPROVAL');
    if (/可以兼任|無限制/.test(r.owner_sod.replaceAll('不等於可以兼任', ''))) e.add('BLANK_TO_NO_SOD');
    if (r.owner_sod__status !== 'UNKNOWN' && !r.owner_sod__sources.includes('WB-APPR')) e.add('INVENTED_SOD');
    if (r.owner_role__status === 'CONFIRMED') {
      for (const v of verbs) {
        const ok = (IMAGE[r.governing_role_row] || {})[v];
        if (!ok) { e.add('CONFIRMED_VERB_NOT_IN_IMAGE'); continue; }
        const line = role.split('\n').find(l => l.startsWith(v + '：')) || role, got = rolesIn(line);
        if (got.some(x => !ok.includes(x))) e.add('CONFIRMED_ROLE_NOT_IN_IMAGE');
      }
    }
    if (verbs.some(v => ['Approve', 'Cancel', 'Delete'].includes(v)) && r.owner_allowed_action__status === 'CONFIRMED') e.add('HIGH_RISK_AUTO_CONFIRMED');
    if (verbs.includes('Approve') && r.owner_sod__status === 'UNKNOWN' && id !== 'ACT-SHIP-190') e.add('APPROVE_WITHOUT_SELF_APPROVAL_NOTE');
    if (/^ACT-SHIP-(208|502)$/.test(id) && !(r.owner_editable_fields.includes('不含路線節點') && r.owner_role__sources.includes('OD-Q11'))) e.add('ROUTE_EXCEPTION_LOST');
    if (id === 'ACT-SYS-011' && (rolesIn(role).join() !== ADM || !r.owner_role__sources.includes('OD-Q12'))) e.add('SCHEDULE_NOT_ADMIN_ONLY');
    if (id === 'ACT-C20-SKU-DETAILS-W01' && [...new Set(rolesIn(role))].join() !== [PM, ADM].join()) e.add('SKU_MASTER_NOT_PM');
    if (id === 'ACT-C20-SKU-REGIONAL-DETAILS-W01' && !/^只限價格/.test(r.owner_editable_fields)) e.add('PRICE_ROUTE_WIDENED');
    if (r.owner_company_site_warehouse_scope__status === 'CONFIRMED') e.add('SCOPE_FABRICATED');
  });
  if (rows.length !== expected.length) e.add('ID_COUNT');
  const byId = new Map(rows.map(r => [r.event_row_id, r])), pairs = new Set();
  for (const c of cells) {
    const r = byId.get(c.event_row_id), k = c.event_row_id + '|' + c.field;
    if (pairs.has(k)) e.add('DUPLICATE_CELL'); pairs.add(k);
    if (!r || r[c.field] !== c.candidate_value || r[c.field + '__status'] !== c.status || r[c.field + '__reason'] !== c.reason) e.add('CELL_EVENT_MISMATCH');
    if (!c.source_locations) e.add('CELL_WITHOUT_LOCATION');
  }
  if (pairs.size !== expected.length * 6) e.add('CELL_COVERAGE');
  return [...e];
}

function unzip(b) {
  const out = {}; let p = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), n = b.readUInt16LE(p + 10), o = b.readUInt32LE(p + 16);
  while (n--) {
    const m = b.readUInt16LE(o + 10), cs = b.readUInt32LE(o + 20), nl = b.readUInt16LE(o + 28), xl = b.readUInt16LE(o + 30), cl = b.readUInt16LE(o + 32), lo = b.readUInt32LE(o + 42);
    const name = b.toString('utf8', o + 46, o + 46 + nl), s = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28), d = b.subarray(s, s + cs);
    out[name] = m ? zlib.inflateRawSync(d) : d; o += 46 + nl + xl + cl;
  }
  return out;
}
const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function sheet(xml) {
  return [...xml.matchAll(/<row r="\d+"[^>]*>(.*?)<\/row>/gs)].map(m => Object.fromEntries([...m[1].matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>(?:<is><t[^>]*>([\s\S]*?)<\/t><\/is>)?<\/c>)/g)].map(c => [c[1], un(c[2] || '')])));
}

const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const rows = csv(read('EVENT-REVIEW.csv')), cells = csv(read('CELL-REVIEW.csv')), sources = csv(read('SOURCES.csv'));
const input = fs.readFileSync(path.join(pkg, 'inputs/events/EVENTS-BY-PAGE.csv'));
const lock = JSON.parse(fs.readFileSync(path.join(pkg, 'SOURCE-LOCK.json'), 'utf8')).records;
const expected = csv(input.toString('utf8')).map(r => ({ event_row_id: r.event_row_id, row_type: r.row_type, sha: sha(JSON.stringify(Object.values(r))) }));
const checks = [], ok = (id, pass, detail) => checks.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) });

const base = validate(rows, cells, sources, expected);
ok('REAL-01 candidate passes every rule', base.length === 0, base);
ok('REAL-02 input CSV matches its pin', sha(input) === lock.find(x => x.path === 'inputs/events/EVENTS-BY-PAGE.csv').sha256);
ok('REAL-03 372 ids = 150 actions + 222 groups', rows.length === 372 && rows.filter(r => r.row_type === 'ACTION').length === 150 && rows.filter(r => r.row_type === 'UNLINKED_CONTROL_GROUP').length === 222);
ok('REAL-04 2232 cells each with a source location', cells.length === 2232 && cells.every(c => c.source_locations));
ok('REAL-05 every source file is a pinned input or Owner decision file', sources.every(s => s.file === 'OWNER-DECISIONS.md' ? s.file_sha256 === sha(fs.readFileSync(path.join(pkg, s.file))) : lock.some(l => l.path === s.file && l.sha256 === s.file_sha256)));
const questions = read('OPEN-QUESTIONS.md');
ok('REAL-06 every cited question exists and every question is used', (() => { const cited = new Set(cells.flatMap(c => c.questions.split(';').filter(Boolean))), have = new Set([...questions.matchAll(/^## (Q\d+)/gm)].map(m => m[1])); return [...cited].every(q => have.has(q)) && [...have].every(q => cited.has(q)); })());
const cov = read('COVERAGE.md');
ok('REAL-07 coverage lists every id exactly once', rows.every(r => cov.split('`' + r.event_row_id + '`').length === 2));
const book = unzip(fs.readFileSync(path.join(root, 'EVENT-REVIEW-WORKBOOK.xlsx'))), s3 = sheet(book['xl/worksheets/sheet3.xml'].toString('utf8')), s4 = sheet(book['xl/worksheets/sheet4.xml'].toString('utf8'));
ok('REAL-08 workbook has no formula, macro or external link', !Object.keys(book).some(n => /vba|externalLink/i.test(n)) && Object.entries(book).filter(([n]) => /worksheets/.test(n)).every(([, b]) => !b.includes('<f>') && !b.includes('<f ')));
ok('REAL-09 workbook event rows equal the CSV', s3.length === 373 && rows.every((r, i) => { const w = s3[i + 1]; return w.A === r.event_row_id && FIELDS.every((f, k) => { const v = w[String.fromCharCode(70 + k)]; return r[f + '__status'] === 'NOT_BUSINESS_REVIEW' ? v === '工程項，不代填' : v === r[f]; }) && !w.P && !w.Q && !w.R && w.S === 'FALSE'; }));
ok('REAL-10 workbook cell rows equal the CSV', s4.length === 2233 && cells.every((c, i) => s4[i + 1].A === c.event_row_id && s4[i + 1].C === c.candidate_value));

// Counterexamples: each mutation must raise the named rule.
const clone = x => x.map(r => ({ ...r })), at = (R, id) => R.find(r => r.event_row_id === id), grp = R => R.find(r => r.row_type !== 'ACTION');
const bad = [
  ['duplicate id', 'DUPLICATE_ID', R => { R[1].event_row_id = R[0].event_row_id; }],
  ['dropped id', 'ID_COUNT', R => { R.pop(); }],
  ['renamed id', 'ID_OR_TYPE_CHANGED', R => { R[5].event_row_id += '-NEW'; }],
  ['group relabelled as action', 'ID_OR_TYPE_CHANGED', R => { grp(R).row_type = 'ACTION'; }],
  ['source row altered', 'SOURCE_ROW_HASH', R => { R[0].source_row_sha256 = '0'.repeat(64); }],
  ['owner acceptance pre-filled', 'AUTO_ACCEPTANCE', R => { R[3].owner_acceptance = '採用'; }],
  ['codex acceptance pre-filled', 'AUTO_ACCEPTANCE', R => { R[3].codex_acceptance = 'OK'; }],
  ['apply flag turned on', 'AUTO_APPLY', R => { R[3].allowed_to_apply = 'TRUE'; }],
  ['approval blanked', 'SILENT_BLANK', R => { R[1].owner_approval = ''; }],
  ['unknown approval written as not needed', 'BLANK_TO_NO_APPROVAL', R => { R[1].owner_approval = '待定，視為不需核准'; }],
  ['unknown approval written as allowed', 'UNKNOWN_CONVERTED', R => { R[1].owner_approval = '允許'; }],
  ['unknown segregation written as free', 'BLANK_TO_NO_SOD', R => { R[1].owner_sod = '待定，可以兼任'; }],
  ['invented segregation rule', 'INVENTED_SOD', R => { const r = at(R, 'ACT-INV-002'); r.owner_sod = '下單者不得收貨'; r.owner_sod__status = 'PROPOSED'; }],
  ['invalid status', 'BAD_STATUS', R => { R[2].owner_role__status = 'APPROVED'; }],
  ['unregistered source', 'BAD_SOURCE', R => { R[2].owner_role__sources = 'IMG-R99'; }],
  ['missing reason', 'NO_REASON', R => { R[2].owner_role__reason = ''; }],
  ['conflict without a question', 'CONFLICT_WITHOUT_QUESTION', R => { at(R, 'ACT-SHIP-105').owner_role__questions = ''; }],
  ['conflict with one source', 'CONFLICT_ONE_SIDED', R => { at(R, 'ACT-SHIP-105').owner_role__sources = 'WB-APPR'; }],
  ['confirmed from the older draft only', 'CONFIRMED_WITHOUT_OWNER_SOURCE', R => { const r = at(R, 'ACT-SHIP-102'); r.owner_editable_fields__status = 'CONFIRMED'; r.owner_editable_fields__sources = 'WB-ROLE;CSV'; }],
  ['control group force-filled', 'CONTROL_FORCE_FILLED', R => { const r = grp(R); r.owner_role = '船務'; r.owner_role__status = 'PROPOSED'; }],
  ['business action skipped as engineering', 'ACTION_SKIPPED', R => { at(R, 'ACT-SHIP-105').owner_role__status = 'NOT_BUSINESS_REVIEW'; }],
  ['approve auto-confirmed', 'HIGH_RISK_AUTO_CONFIRMED', R => { at(R, 'ACT-SHIP-105').owner_allowed_action__status = 'CONFIRMED'; }],
  ['delete auto-confirmed for admin', 'HIGH_RISK_AUTO_CONFIRMED', R => { at(R, 'ACT-MD-003').owner_allowed_action__status = 'CONFIRMED'; }],
  ['approve role confirmed though no image grants it', 'CONFIRMED_VERB_NOT_IN_IMAGE', R => { at(R, 'ACT-PO-105').owner_role__status = 'CONFIRMED'; }],
  ['purchasing edits shipping plan as confirmed', 'CONFIRMED_ROLE_NOT_IN_IMAGE', R => { const r = at(R, 'ACT-SHIP-007'); r.owner_role += '、採購'; }],
  ['operations specialist updates ETA as confirmed', 'CONFIRMED_ROLE_NOT_IN_IMAGE', R => { const r = at(R, 'ACT-SHIP-503'); r.owner_role = '營運專員、' + r.owner_role; }],
  ['self-approval note removed', 'APPROVE_WITHOUT_SELF_APPROVAL_NOTE', R => { const r = at(R, 'ACT-PO-105'); r.owner_sod = '待定'; r.owner_sod__status = 'UNKNOWN'; }],
  ['position update widened to route nodes', 'ROUTE_EXCEPTION_LOST', R => { at(R, 'ACT-SHIP-502').owner_editable_fields = '物流位置與路線節點'; }],
  ['shared password users get the schedule', 'SCHEDULE_NOT_ADMIN_ONLY', R => { at(R, 'ACT-SYS-011').owner_role = '營運專員、管理員'; }],
  ['shared password registered as a source', 'FORBIDDEN_SOURCE', (R, C, S) => { S.push({ source_id: '共用密碼', file: 'x' }); }],
  ['operations specialist edits SKU master', 'SKU_MASTER_NOT_PM', R => { const r = at(R, 'ACT-C20-SKU-DETAILS-W01'); r.owner_role = 'Edit：營運專員、PM、管理員'; }],
  ['price route carries other fields', 'PRICE_ROUTE_WIDENED', R => { at(R, 'ACT-C20-SKU-REGIONAL-DETAILS-W01').owner_editable_fields = '價格、ASIN、合規欄'; }],
  ['company scope fabricated as confirmed', 'SCOPE_FABRICATED', R => { at(R, 'ACT-SHIP-001').owner_company_site_warehouse_scope__status = 'CONFIRMED'; }],
  ['export hidden behind read', 'EXTRA_OPERATION_HIDDEN', R => { const r = at(R, 'ACT-CARR-004'); r.owner_allowed_action = 'Read：候選允許'; }],
  ['submit hidden inside an edit row', 'VERB_NOT_SHOWN', R => { const r = at(R, 'ACT-SHIP-104'); r.owner_allowed_action = 'Edit：候選允許'; }],
  ['verb outside the closed list', 'VERB_NOT_LISTED', R => { at(R, 'ACT-SHIP-104').permission_verbs = 'Everything'; }],
  ['compound flag without explanation', 'COMPOUND_WITHOUT_NOTE', R => { at(R, 'ACT-SHIP-301').compound_note = ''; }],
  ['formula injection', 'FORMULA_INJECTION', R => { R[1].owner_role = '=HYPERLINK("x")'; }],
  ['cell file drifts from event file', 'CELL_EVENT_MISMATCH', (R, C) => { C[0].candidate_value += 'x'; }],
  ['cell missing', 'CELL_COVERAGE', (R, C) => { C.pop(); }],
  ['cell without location', 'CELL_WITHOUT_LOCATION', (R, C) => { C[9].source_locations = ''; }],
];
bad.forEach(([name, code, f], i) => {
  const R = clone(rows), C = clone(cells), S = clone(sources); f(R, C, S);
  const got = validate(R, C, S, expected);
  ok('BAD-' + String(i + 1).padStart(2, '0') + ' ' + name, got.includes(code), code);
});
// Parser counterexample: a naive split must disagree with the structural parser, proving quoted commas are present and handled.
ok('PARSE-01 structural CSV parsing is needed and used', input.toString('utf8').split('\n')[1].split(',').length !== 39 && Object.keys(csv(input.toString('utf8'))[0]).length === 39);
ok('IO-01 no guarded network, process or server attempt', globalThis.__KM_OFFLINE_IO_EVENTS().length === 0);

const report = { suite: 'phase2 room C events', passed: checks.filter(c => c.pass).length, total: checks.length, counterexamples: bad.length, guardEvents: globalThis.__KM_OFFLINE_IO_EVENTS().length, checks };
if (process.argv[3]) fs.writeFileSync(path.resolve(process.argv[3]), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ ...report, checks: checks.filter(c => !c.pass) }));
if (report.passed !== report.total) process.exitCode = 1;
