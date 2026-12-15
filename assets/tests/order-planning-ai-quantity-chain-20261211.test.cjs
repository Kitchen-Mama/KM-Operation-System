'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { loadBundle, loadGs, plain, read } = require('./po-main-core-helpers.cjs');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const vm = require('node:vm');
const scope = { company: 'FIXTURE', country: 'US', marketplace: 'Amazon' }, sku = 'SYNTHETIC-SKU';

function world() {
  let c = loadBundle();
  for (const name of ['23_recommendation_persistence_repository', '24_recommendation_orchestrator',
    '42_api_v1_recommendation_workspace', '43_api_v1_gap_materialization',
    '47_api_v1_recommendation_generation', '48_api_v1_request_order_draft_job', '68_request_generation_lifecycle']) c = loadGs(c, name);
  const sheets = {}, properties = new Map();
  let held = false, writes = 0, serial = 0;
  function sheet(name, headers, rows = []) {
    const grid = [headers.slice(), ...rows.map(row => headers.map(k => row[k] == null ? '' : row[k]))];
    function range(r, col, nr = 1, nc = 1) {
      return { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => grid[r - 1 + i]?.[col - 1 + j] ?? '')),
        setValues(values) { writes++; values.forEach((row, i) => { grid[r - 1 + i] ||= []; row.forEach((v, j) => { grid[r - 1 + i][col - 1 + j] = v; }); }); return this; },
        setNumberFormat() { return this; } };
    }
    sheets[name] = { getName: () => name, getLastRow: () => grid.length, getLastColumn: () => headers.length,
      getRange: range, getDataRange: () => range(1, 1, grid.length, headers.length) };
  }
  const ss = { getId: () => 'SYNTHETIC-DB', getSpreadsheetTimeZone: () => 'Asia/Taipei', getSheetByName: name => sheets[name] || null };
  function acquire() { if (held) return false; held = true; return true; }
  c.SpreadsheetApp = { getActiveSpreadsheet: () => ss, flush() {} };
  c.LockService = { getScriptLock: () => ({ tryLock: acquire, releaseLock() { held = false; } }) };
  c.Utilities = { getUuid: () => 'fixture-' + (++serial), DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (_algorithm, text) => [...crypto.createHash('sha256').update(text).digest()] };
  c.Session = { getScriptTimeZone: () => 'Asia/Taipei' };
  c.RECOMMENDATION_TARGET_SPREADSHEET_ID_ = 'SYNTHETIC-DB';
  c.requestOrderDraftV2FlatCutoverEnabled_ = () => true;
  c.procurementTimestamp_ = c.gapJobTimestamp_ = () => '2026-12-11 20:00:00';
  c.jsonResponse_ = value => value;
  c.procurementEnsureSheet_ = (_ss, name) => { assert.ok(sheets[name], 'fixture schema must exist: ' + name); return sheets[name]; };
  c.sheetEnsureColumns_ = sh => sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  c.gapJobScriptProps_ = () => ({ get: key => properties.get(key), set: (key, value) => properties.set(key, value) });
  c.PropertiesService = { getScriptProperties: () => ({ getProperty: key => properties.get(key) || null,
    setProperty: (key, value) => properties.set(key, value), deleteProperty: key => properties.delete(key) }) };
  c.gapJobScriptLock_ = () => ({ acquire, release() { held = false; } });
  c.gapBatchEnvelope_ = (success, data, code) => ({ success, data, code });
  c.gapJobDefaultEnv_ = () => ({});
  const gapState = { status: 'DONE', runId: 'SYNTHETIC-GAP', calculationMonth: '2026-12', finishedAt: '2026-12-11 20:00:00' };
  c.gapJobReadStateChecked_ = () => ({ contract: 'GAP_JOB_STATE_READ_V1', read: 'OK', product: 'ORDER_PLANNING', state: gapState });
  sheet(c.KMRDV2P.HEADER_TABLE, c.KMRDV2.V2_HEADERS);
  sheet(c.KMPR.RUN_JOURNAL_TABLE, c.KMPR.RUN_JOURNAL_HEADERS);
  sheet('sku_details', ['sku', 'units_per_carton'], [{ sku, units_per_carton: 40 }]);
  function project({ opening = 60, demand = 100, overseas = 10, factory = 50, incoming = 80 } = {}) {
    const months = ['2027-01', '2027-02', '2027-03', '2027-04'];
    const projection = c.recoWsBuildMonthlyProjection_(months, opening, Object.fromEntries(months.map(m => [m, demand])),
      incoming ? [{ eta: '2027-01-15', qty: incoming }] : [], 40, null, null, null, overseas, factory);
    const row = c.gapOpMapFromLines_([{ monthlyProjection: projection }], scope, sku, '2026-12');
    row.calculated_at = row.updated_at = '2026-12-11 20:00:00';
    row.note = String(row.note || '') + ' | CALC D=2026-12-10 AT=2026-12-11T20:00:00 TZ=Asia/Taipei RUN=SYNTHETIC-GAP';
    sheet('order_planning_gap', Object.keys(row), [row]);
    return { row, projection };
  }
  function run() {
    const env = c.reqDraftJobDefaultEnv_();
    const start = c.reqDraftJobStart_(env, scope, {});
    assert.equal(start.success, true, JSON.stringify(start));
    const done = c.reqDraftJobContinue_(env, start.data.runId);
    assert.equal(done.data.status, 'DONE', JSON.stringify(done));
    return done;
  }
  function readback() { const result = c.handleGetActiveRequestOrderDraftReadback_({ payload: { scope, planningCycle: '2026-12' } }); assert.equal(result.success, true, JSON.stringify(result)); return result; }
  return { c, sheet, project, run, readback, gapState, sheets, properties, writes: () => writes };
}

test('AI read recovery uses the real locked writer once and leaves one canonical row and journal', () => {
  const h=world();h.project();const read=h.c.rpoFlatLoadActive_;let reads=0;
  h.c.rpoFlatLoadActive_=function(...args){if(++reads===1)throw Error('Service Spreadsheets failed while accessing document SYNTHETIC');return read(...args);};
  const done=h.run();assert.equal(done.data.counts.created,1);assert.equal(reads,2);
  assert.equal(h.sheets[h.c.KMRDV2P.HEADER_TABLE].getLastRow(),2);
  assert.equal(h.sheets[h.c.KMPR.RUN_JOURNAL_TABLE].getLastRow(),2);
  assert.equal(h.readback().data.drafts.length,1);
});

test('a service exception after the real header commit is unknown, not retried or falsely successful', () => {
  const h=world();h.project();const sh=h.sheets[h.c.KMRDV2P.HEADER_TABLE],getRange=sh.getRange;let writes=0;
  sh.getRange=function(...args){const range=getRange(...args),set=range.setValues;range.setValues=function(values){writes++;set(values);throw Error('Service Spreadsheets failed while accessing document SYNTHETIC');};return range;};
  const done=h.run();assert.equal(writes,1);assert.equal(done.data.counts.failed,1);assert.equal(done.data.counts.created,0);
  assert.equal(done.data.reasonCounts.WRITE_OUTCOME_UNKNOWN,1);assert.equal(sh.getLastRow(),2);
  assert.equal(h.sheets[h.c.KMPR.RUN_JOURNAL_TABLE].getLastRow(),1);
});

test('real projection -> materialized row -> AI job -> locked flat writer -> readback all use net batches', () => {
  const h = world(), { row, projection } = h.project();
  assert.deepEqual(plain(projection.map(t => t.remainingGapQty)), [40, 20, 100, 100]);
  assert.deepEqual(plain(projection.map(t => t.productionBatchQty)), [0, 0, 120, 80]);
  const dto = h.c.KMREC.generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 });
  assert.equal(dto.totalRecommendedQty, 120);
  const done = h.run();
  assert.equal(done.data.counts.created, 1, JSON.stringify(done));
  const rb = h.readback();
  assert.equal(rb.success, true, JSON.stringify(rb));
  assert.equal(rb.data.drafts.length, 1, JSON.stringify(rb));
  const tiers = rb.data.drafts[0].tiers;
  assert.deepEqual(plain(tiers.map(t => t.recommendedQty)), [0, 0, 120]);
  assert.deepEqual(plain(tiers.map(t => t.orderQty)), [0, 0, 120]);
  assert.equal(tiers.reduce((sum, t) => sum + t.orderQty, 0), dto.totalRecommendedQty);
  assert.equal(h.c.KMREC.readProductionLedger(row).totalBatchT1T3, dto.totalRecommendedQty);
});

test('one carton covers later monthly needs without rounding each period again; T4 stays excluded', () => {
  const h = world(), { row } = h.project({ opening: 0, demand: 10, overseas: 0, factory: 0, incoming: 0 });
  h.run();
  assert.deepEqual(plain(h.readback().data.drafts[0].tiers.map(t => t.orderQty)), [40, 0, 0]);
  assert.equal(h.c.KMREC.generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 }).totalRecommendedQty, 40);
});

test('fully covered demand creates no AI order draft', () => {
  const h = world(), { row } = h.project({ opening: 1000 });
  assert.equal(h.c.KMREC.generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 }).totalRecommendedQty, 0);
  h.run();
  assert.equal(h.readback().data.drafts.length, 0);
});

test('excluded Like New rows never create AI drafts, even with stale positive quantities', () => {
  const h = world(), { row } = h.project();
  const excluded = { ...row, calculation_status: 'SKIPPED', note: 'LIKE_NEW_NOT_PLANNED | ' + row.note };
  h.sheet('order_planning_gap', Object.keys(excluded), [excluded]);
  assert.equal(h.c.reqDraftJobStart_(h.c.reqDraftJobDefaultEnv_(), scope, {}).code, 'REQUEST_ORDER_DRAFT_EMPTY_SCOPE');
  assert.equal(h.writes(), 0);
  assert.equal(h.readback().data.drafts.length, 0);
  assert.equal(h.c.KMREC.generateOrderPlanningRecommendation(excluded, { unitsPerCarton: 40 }).totalRecommendedQty, null);
});

test('cancelled gap run and unprovable row lineage cannot create drafts', () => {
  const h = world(); h.project(); h.gapState.status = 'CANCELLED';
  const start = h.c.reqDraftJobStart_(h.c.reqDraftJobDefaultEnv_(), scope, {});
  assert.equal(start.code, 'ORDER_PLANNING_GAP_NOT_READY'); assert.equal(h.writes(), 0);
  h.gapState.status = 'DONE'; h.gapState.runId = 'OTHER-GAP';
  const done = h.run(); assert.equal(done.data.counts.created, 0); assert.equal(h.writes(), 0);
});

test('GS flat bridge preserves unavailable and stale recommendation refusals before any draft write', () => {
  for (const recommendation of [{ action: 'MANUAL_REVIEW', stale: false }, { action: 'NEW_ORDER', stale: true }]) {
    const h = world(), { row } = h.project();
    const built = h.c.recGenBuildGapDraftBody_({ ...scope, sku }, row, 40, { timezone: 'Asia/Taipei' });
    assert.equal(built.ok, true);
    built.body.recommendation = recommendation;
    const result = h.c.rpoGenerateMonthlyFlatResult_(built.body);
    assert.equal(result.data.wrote, false, JSON.stringify(result));
    assert.equal(h.writes(), 0);
  }
});

test('checked DONE run identity is retained and a changed generation stops before writing', () => {
  const h = world(); h.project();
  const env = h.c.reqDraftJobDefaultEnv_();
  assert.deepEqual(plain(env.readGapBinding()), { jobRunId: 'SYNTHETIC-GAP', jobStatus: 'DONE' });
  const start = h.c.reqDraftJobStart_(env, scope, {});
  h.gapState.runId = 'REPLACEMENT-GAP';
  const result = h.c.reqDraftJobContinue_(env, start.data.runId);
  assert.equal(result.data.status, 'FAILED');
  assert.equal(result.data.lastError, 'GAP_GENERATION_CHANGED');
  assert.equal(h.writes(), 0);
});

test('running, failed, unknown and unsupported checked gap states never become absent', () => {
  for (const status of ['RUNNING', 'FAILED', 'CANCELLED', 'UNKNOWN']) {
    const h = world(); h.project(); h.gapState.status = status;
    assert.equal(h.c.reqDraftJobStart_(h.c.reqDraftJobDefaultEnv_(), scope, {}).code, 'ORDER_PLANNING_GAP_NOT_READY', status);
    assert.equal(h.writes(), 0);
  }
  const h = world(); h.project(); h.gapState.stateVersion = 2;
  assert.equal(h.c.reqDraftJobStart_(h.c.reqDraftJobDefaultEnv_(), scope, {}).code, 'ORDER_PLANNING_GAP_NOT_READY');
});

test('AI regeneration does not overwrite an operator quantity or duplicate a draft', () => {
  const h = world(); h.project(); h.run();
  const draft = h.readback().data.drafts[0];
  const edit = h.c.rpoEditMonthlyFlatResult_({ draftId: draft.draftId,
    expectedToken: h.c.rpoFlatTokenForDraft_({}, draft.draftId).expectedToken,
    edits: [{ naturalKey: { request_bucket: 'T3' }, fields: { order_qty: 160, note: 'synthetic operator decision' } }], actor: 'fixture-operator' });
  assert.equal(edit.success, true, JSON.stringify(edit));
  const result = h.run();
  assert.equal(result.data.counts.regenerated, 1, JSON.stringify(result));
  const after = h.readback().data.drafts;
  assert.equal(after.length, 1);
  assert.equal(after[0].tiers[2].recommendedQty, 120);
  assert.equal(after[0].tiers[2].orderQty, 160);
});

test('fresh NO_ACTION clears a previous system suggestion through the real AI job and locked GS writer', () => {
  const h = world(); h.project(); h.run();
  const before = h.readback().data.drafts[0];
  assert.equal(before.tiers[2].recommendedQty, 120);
  const { row } = h.project({ opening: 1000 });
  assert.equal(h.c.KMREC.generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 }).recommendationAction, 'NO_ACTION');
  for (let i = 0; i < 2; i++) {
    const done = h.run(); assert.equal(done.data.counts.regenerated, 1, JSON.stringify(done));
    const drafts = h.readback().data.drafts; assert.equal(drafts.length, 1);
    assert.equal(drafts[0].draftId, before.draftId);
    assert.deepEqual(plain(drafts[0].tiers.map(t => t.recommendedQty)), [0, 0, 0]);
    assert.deepEqual(plain(drafts[0].tiers.map(t => t.orderQty)), [0, 0, 0]);
  }
});

test('actual recommendation card displays the same net total, not demand or raw gap', () => {
  const h = world(), { row } = h.project();
  const dto = h.c.KMREC.generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 });
  const names = ['_roRecoKeyOf_', '_roRecoFmtQty', '_roRecoActionHtml'];
  const vars = ['RO_RECO_ACTION_LABEL', 'RO_RECO_TOKEN_TEXT', 'RO_RECO_ACTION_SUMMARY', 'RO_RECO_LEDGER_NOTE_'];
  const ctx = vm.createContext({ window: { KMREC: h.c.KMREC }, _roRecoByKey: {}, _opMatRowFor_: () => row,
    _roEsc: value => String(value), _opGapProvisionalFor_: () => null, _opMatRowIsCurrent_: () => true });
  vm.runInContext(extract(read('assets/js/pages/request-order.js'), n => names.includes(n), n => vars.includes(n)).map(p => p.text).join('\n'), ctx);
  ctx._roRecoByKey[ctx._roRecoKeyOf_(scope, sku)] = dto;
  const html = ctx._roRecoActionHtml({ ...scope, sku });
  assert.match(html, /ro-reco-action__total-qty">120</);
  assert.doesNotMatch(html, /ro-reco-action__total-qty">(?:160|300|400)</);
});
