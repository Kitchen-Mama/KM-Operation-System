'use strict';
// 1) the field accounting refuses lost, duplicated or invented fields; 2) each model rule has a test that fails when the rule is broken.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const { test, assert, done } = require('./harness.cjs')('TOOLING'), L = require('../tools/lib.cjs');
const H = 'target_table,column,column_status,source_columns,purpose,purpose_certainty,key_candidate,pending\n', G = 'source_table,source_column\n';
function run(cols, legacy, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmc2mut-'));
  try { fs.writeFileSync(path.join(dir, 'FINAL-COLUMNS.csv'), H + cols); fs.writeFileSync(path.join(dir, 'LEGACY-DISPOSITION.csv'), G + legacy); return L.build({ id: 'X', sourceTabs: ['t'], legacyTables: ['t'], tabs: { t: { name: 't', role: 'FINAL' } }, overrides, additions: {} }, dir); }
  finally { fs.rmSync(dir, { recursive: true }); }
}
const a = 't,a,SOURCE_KEEP,t.a,"p, ""q""",NAME,,\n', b = 't,b,SOURCE_KEEP,t.b,p,DOC,,\n';
test('A01 complete input is accepted; quoted commas survive', () => { const r = run(a + b, 't,a\nt,b\n'); assert.equal(r.rows.length, 2); assert.equal(r.rows[0].meaning, 'p, "q"'); assert.equal(L.parseCsv(L.toCsv(r.rows))[0].meaning, 'p, "q"'); });
test('A02 lost field is refused', () => assert.throws(() => run(a, 't,a\nt,b\n'), /"missing":\["t\.b"\]/));
test('A03 invented source field is refused', () => assert.throws(() => run(a + b, 't,a\n'), /"extra":\["t\.b"\]/));
test('A04 duplicated field is refused', () => assert.throws(() => run(a + a, 't,a\n'), /DUP/));
test('A05 retirement without a gate is refused', () => assert.throws(() => run(a, 't,a\n', { t: { a: { final: 'LEAVE_AFTER_GATE' } } }), /LEAVE_WITHOUT_GATE/));
test('A06 mapping a field that does not exist is refused', () => assert.throws(() => run(a, 't,a\n', { t: { zz: {} } }), /OVERRIDE_NO_FIELD/));
test('A07 broken CSV width is refused', () => assert.throws(() => run('t,a\n', 't,a\n'), /CSV_WIDTH/));
const MUT = [
  ['b1', 'routes', "new Set(['ADMIN', 'COO'])", "new Set(['ADMIN', 'COO', 'MANAGER'])"], ['b1', 'routes', "return { state: 'UNMAPPED', hintOnly: hint }", "return hint.length ? { state: 'MAPPED' } : { state: 'UNMAPPED', hintOnly: hint }"],
  ['b1', 'routes', "if (orphan.length)", 'if (false)'], ['b1', 'routes', "return top.length > 1 ?", 'return false ?'],
  ['b2', 'jobs', "repeatDispatch: blank(job.dispatch_committed_at)", 'repeatDispatch: true'], ['b2', 'jobs', "|| 'unknown']++", "|| 'ready']++"], ['b2', 'jobs', 'generation === job.generation', 'true'],
  ['b3', 'procurement', "if (missing.length || differs.length)", 'if (missing.length)'], ['b3', 'procurement', 'extraOwner: null', "extraOwner: 'SITE-A'"], ['b3', 'procurement', "if (active) return", 'if (false) return'], ['b3', 'procurement', "currentInput !== run.input_version ?", 'false ?'], ['b3', 'procurement', "if (cmd.permission !== 'ALLOW')", "if (cmd.permission === 'DENY')"],
  ['b4', 'packing', "if (!all.length) return 'NO_RULE'", "if (!all.length) return 'ALLOWED'"], ['b4', 'packing', "if (draft.base_version !== base)", 'if (false)'], ['b4', 'packing', "flags.push({ code: 'FACT_MISSING', fact: f })", 'void 0'],
  ['b5', 'tax', "rates.length === 1 ? 'ONE_ROW' : 'AMBIGUOUS'", "'ONE_ROW'"], ['b5', 'tax', "if (a.component_code !== b.component_code) continue;", ''], ['b5', 'tax', "const FX = ['fx_rate', 'fx_rate_date']", "const FX = ['fx_rate', 'fx_rate_date', 'duty_rate']"], ['b5', 'tax', "if (cleared.length)", 'if (false)']
];
MUT.forEach(([card, model, from, to], n) => test('M' + String(n + 1).padStart(2, '0') + ' ' + card + ' tests catch a broken rule: ' + from.slice(0, 48), () => {
  const file = path.resolve(__dirname, '../model/' + model + '.cjs'), suite = path.resolve(__dirname, card + '.cjs'), src = fs.readFileSync(file, 'utf8');
  assert.equal(src.split(from).length, 2, 'ANCHOR');
  const m = new Module(file); m.filename = file; m.paths = module.paths; m._compile(src.replace(from, () => to), file);
  const log = console.log, code = process.exitCode, saved = require.cache[file]; let out;
  try { require.cache[file] = m; m.loaded = true; delete require.cache[suite]; console.log = x => { out = JSON.parse(x); }; require(suite); }
  finally { console.log = log; process.exitCode = code; if (saved) require.cache[file] = saved; else delete require.cache[file]; delete require.cache[suite]; }
  assert.ok(out.total > 10); assert.ok(out.failed.length > 0, 'MUTANT_SURVIVED');
}));
done();
