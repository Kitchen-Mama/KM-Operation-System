'use strict';
// Local only: real router/health, recording business handlers and synthetic GAS services.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');
const MAIN = 'd2c59aa6979971f29bf765a875fbcab4ca448b88';
const U = '55c94c4442ceaa727c34da1a74819c49af5084ef';
const GS = 'assets/specs/active/apps-script/';
const R01 = GS + '01_router.gs', H63 = GS + '63_api_v1_system_health.gs';
const lf = s => s.replace(/\r\n/g, '\n');
const read = p => lf(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const git = args => cp.execFileSync('git', ['-c', 'safe.directory=' + ROOT.replace(/\\/g, '/'), ...args],
  { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const at = (rev, p) => lf(git(['show', rev + ':' + p]));
const BASE_R = at(MAIN, R01), BASE_H = at(MAIN, H63);
const ROUTER = read(R01), HEALTH = read(H63);
const plain = x => JSON.parse(JSON.stringify(x));
function context(source) { const c = vm.createContext({}); vm.runInContext(source, c); return c; }
const OLD = context(BASE_H), NOW = context(HEALTH);
const STAMP = OLD.SYS_BUILD_VERSION_ + '-ND3';
const ROWS = [
  ['updateShippingPlanStatus', 'handleUpdateShippingPlanStatus_', '11_shipping_plan_handlers.gs', 'Shipping Plan Review - status transitions (owner = 11_; ND3)'],
  ['completeShippingPlan', 'handleCompleteShippingPlan_', '11_shipping_plan_handlers.gs', 'Shipping Plan Review - complete a plan (owner = 11_; ND3)'],
  ['updateShippingPlanLineQty', 'handleUpdateShippingPlanLineQty_', '11_shipping_plan_handlers.gs', 'Shipping Plan Review - line quantities (owner = 11_; ND3)'],
  ['appendShippingPlanNote', 'handleAppendShippingPlanNote_', '11_shipping_plan_handlers.gs', 'Shipping Plan Review - plan notes (owner = 11_; ND3)'],
  ['shippingPlan.rateCardOptions', 'handleShippingPlanRateCardOptions_', '11_shipping_plan_handlers.gs', 'Shipping Plan Review - rate-card options read (owner = 11_; ND3)'],
  ['shippingPlan.selectRateCard', 'handleShippingPlanSelectRateCard_', '11_shipping_plan_handlers.gs', 'Shipping Plan Review - rate-card selection save (owner = 11_; ND3)'],
  ['updateShipment', 'handleUpdateShipment_', '12_shipment_handlers.gs', 'Shipment Draft - shipment edits (owner = 12_; ND3)'],
  ['shippingPlan.mixedCartons.save', 'handleWeeklyDraftLines_', '83_api_v1_weekly_draft_lines.gs', 'Shipping Plan Review - mixed-carton save (owner = 83_; ND3)']
];
const ACTIONS = ROWS.map(r => r[0]);
const OWNERS = Object.fromEntries([...new Set(ROWS.map(r => r[2]))].map(f => [f, at(MAIN, GS + f)]));
function replaceOnce(source, from, to) {
  assert.equal(source.split(from).length - 1, 1, 'unique patch anchor: ' + from);
  return source.replace(from, () => to);
}
function postBody(action) {
  return { action, access_session: 'SYNTHETIC_SESSION', packing_version: 'MIXED_CARTONS_V1', mixed_cartons: [], line_edits: [] };
}

function world({ router = ROUTER, health = HEALTH, dropHandler } = {}) {
  const calls = [], properties = {};
  const sheet = { getLastRow: () => 1, getLastColumn: () => 1, getSheetByName: () => sheet };
  const c = vm.createContext({
    Logger: { log() {} },
    Utilities: { getUuid: () => '00000000-0000-0000-0000-000000000000',
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, text) => [...crypto.createHash('sha256').update(String(text)).digest()] },
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({ ...properties }),
      setProperties: p => Object.assign(properties, p), setProperty: (k, v) => { properties[k] = v; },
      deleteProperty: k => { delete properties[k]; } }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getId: () => 'SYNTHETIC_DB' }), openById: id => {
      assert.equal(id, 'SYNTHETIC_DB'); return sheet;
    } },
    jsonResponse_: value => value,
    prodExpectedDbId_: () => 'SYNTHETIC_DB',
    requestOrderDraftV2FlatCutoverEnabled_: () => true
  });
  vm.runInContext(router, c, { filename: R01 });
  vm.runInContext(health, c, { filename: H63 });
  // Other installed owners are modelled present. The eight owners are checked against immutable Main below.
  const handlerNames = new Set(c.SYS_REQUIRED_ACTIONS_.map(r => r.handler));
  for (const m of c.rtrGetReadHandlers_.toString().matchAll(/:\s*(handle[A-Za-z0-9_$]+_)/g)) handlerNames.add(m[1]);
  for (const name of handlerNames) if (typeof c[name] !== 'function') c[name] = body => {
    calls.push({ handler: name, action: body && body.action }); return { success: true };
  };
  // Baseline health does not register these; recording handlers still represent their existing Main declarations.
  for (const [, name] of ROWS) c[name] = body => {
    calls.push({ handler: name, action: body.action }); return { success: true };
  };
  for (const row of [...c.SYS_MODULE_BUILD_STAMPS_, ...c.RTR_PRODUCTION_PROFILE_.module_stamps]) {
    if (c[row.symbol] === undefined && !row.optional) c[row.symbol] = row.expected;
  }
  c.paControl_ = () => null;
  c.paSessionCheck_ = body => body.access_session === 'SYNTHETIC_SESSION'
    ? null : { success: false, code: 'ACCESS_SESSION_REQUIRED', zero_write: true };
  // Only DB identity hashing and external runtime/schema authorities are modelled, not router/profile checks.
  const hash = c.rtrSha256Hex_;
  c.rtrSha256Hex_ = value => value === 'SYNTHETIC_DB' ? c.RTR_PRODUCTION_PROFILE_.db_fp : hash(value);
  c.sysRuntimeAuthorityChecks_ = () => ({ uniform: true, advanced_services: { advanced_sheets_runtime_mode: 'RESOLVED' } });
  if (dropHandler) delete c[dropHandler];
  const post = body => c.doPost({ parameter: {}, postData: { contents: JSON.stringify(body) } });
  return { c, calls, properties, post, health: () => post({ ...postBody('system.health'), probe_actions: ACTIONS }) };
}

test('exact GS delta from immutable Main; U contains the same GS baseline', () => {
  assert.equal(at(U, R01), BASE_R);
  assert.equal(at(U, H63), BASE_H);
  assert.equal(ROUTER, replaceOnce(BASE_R, '"expected": "' + OLD.SYS_BUILD_VERSION_ + '"', '"expected": "' + STAMP + '"'));
  let expected = BASE_H.replaceAll(OLD.SYS_BUILD_VERSION_, STAMP);
  expected = replaceOnce(expected, 'var SYS_REQUIRED_ACTION_LIST_VERSION_ = 20;', 'var SYS_REQUIRED_ACTION_LIST_VERSION_ = 28;');
  const last = BASE_H.split('\n').find(l => l.startsWith("{ action: 'upsertMarketplace'"));
  const lines = ROWS.map(([action, handler, , used]) => "{ action: '" + action + "', handler: '" + handler + "', used_by: '" + used + "' }");
  expected = replaceOnce(expected, last, last + ',\n' + lines.join(',\n'));
  assert.equal(HEALTH, expected, 'only registry/list/SYS/self-stamp edits');
});

test('registry grows by exactly eight unique mappings; list grows 20 -> 28', () => {
  assert.equal(OLD.SYS_REQUIRED_ACTIONS_.length, 63);
  assert.equal(NOW.SYS_REQUIRED_ACTIONS_.length, 71);
  assert.equal(new Set(NOW.SYS_REQUIRED_ACTIONS_.map(r => r.action)).size, 71);
  assert.deepEqual(plain(NOW.SYS_REQUIRED_ACTIONS_.slice(0, 63)), plain(OLD.SYS_REQUIRED_ACTIONS_));
  assert.deepEqual(plain(NOW.SYS_REQUIRED_ACTIONS_.slice(63)).map(r => [r.action, r.handler]), ROWS.map(r => r.slice(0, 2)));
  assert.equal(NOW.SYS_REQUIRED_ACTION_LIST_VERSION_ - OLD.SYS_REQUIRED_ACTION_LIST_VERSION_, 8);
  assert.equal(NOW.SYS_DEPLOYED_ACTION_CONTRACT_VERSION_, 25);
  assert.equal(NOW.SYS_TRANSPORT_CONTRACT_VERSION_, OLD.SYS_TRANSPORT_CONTRACT_VERSION_);
  assert.equal(NOW.SYS_DEPLOYMENT_RELEASE_, OLD.SYS_DEPLOYMENT_RELEASE_);
});

test('no other Production profile, action allowlist, routing or module expectation change', () => {
  const old = context(BASE_R), current = context(ROUTER);
  const expected = plain(old.RTR_PRODUCTION_PROFILE_);
  expected.module_stamps.find(r => r.symbol === 'SYS_BUILD_VERSION_').expected = STAMP;
  assert.deepEqual(plain(current.RTR_PRODUCTION_PROFILE_), expected);
  assert.equal(current.RTR_BUILD_VERSION_, old.RTR_BUILD_VERSION_);
  const expectedRows = plain(OLD.SYS_MODULE_BUILD_STAMPS_);
  expectedRows.find(r => r.symbol === 'SYS_BUILD_VERSION_').expected = STAMP;
  assert.deepEqual(plain(NOW.SYS_MODULE_BUILD_STAMPS_), expectedRows);
});

test('old frontend, including already accepted Package U, remains unchanged', () => {
  // Scoped to the ND3 GS preparation commit itself (U -> 53fef369). Compared against the working tree, this pinned every LATER
  // reviewed frontend change on Main (e.g. FACTORY-POLICY-RETRY-1) as a GS-prep violation.
  assert.equal(git(['diff', '--name-only', U, '53fef369c23710250fd515336ff91511c403bcec', '--', 'index.html', 'assets/js', 'assets/html', 'assets/css']), '');
});

test('baseline RED: real Main health does not know any of the eight existing routes', () => {
  const w = world({ router: BASE_R, health: BASE_H });
  const result = w.health();
  assert.equal(result.success, true);
  assert.equal(result.ok, false);
  assert.deepEqual(plain(result.caller_probe.missing_actions), ACTIONS);
  assert.equal(result.caller_probe.actions.every(r => !r.known_to_this_build), true);
  assert.deepEqual(w.calls, []);
});

test('paired router serves real read-only health with all eight probes available', () => {
  const w = world(), result = w.health();
  assert.equal(result.success, true);
  assert.equal(result.ok, true);
  assert.equal(result.system_health_module_build, STAMP);
  assert.equal(result.required_action_list_version, 28);
  assert.equal(result.required_action_count, 71);
  assert.equal(result.mixed_deployment, false);
  assert.equal(result.caller_probe.all_present, true);
  assert.deepEqual(plain(result.caller_probe.actions).map(r => [r.action, r.handler]), ROWS.map(r => r.slice(0, 2)));
  assert.deepEqual(plain(result.module_build_stamps.stale_modules), []);
  assert.deepEqual(plain(result.module_build_stamps.absent_modules), []);
  assert.equal(result.read_only, true);
  assert.equal(result.db_writes, 0);
  assert.deepEqual(w.calls, []);
  assert.deepEqual(w.properties, {});
});

for (const [action, handler, owner] of ROWS) {
  test('real Main route and declared owner: ' + action, () => {
    assert.equal(read(GS + owner), OWNERS[owner], 'unchanged owner bytes');
    assert.match(OWNERS[owner], new RegExp('^function ' + handler + '\\(', 'm'));
    const w = world();
    assert.equal(w.post(postBody(action)).success, true);
    assert.deepEqual(w.calls, [{ handler, action }]);
  });
  test('missing route still refuses dispatch: ' + action, () => {
    const cut = replaceOnce(ROUTER, "if (action === '" + action + "')", "if (action === '__removed_" + action + "')");
    const w = world({ router: cut });
    assert.equal(w.post(postBody(action)).success, false);
    assert.deepEqual(w.calls, []);
    // Health probes symbols, not route bodies: real dispatch coverage must remain a separate gate.
  });
  test('missing handler still refuses real health and dispatch: ' + action, () => {
    const w = world({ dropHandler: handler }), result = w.health();
    assert.equal(result.ok, false);
    assert.deepEqual(plain(result.caller_probe.missing_actions), [action]);
    assert.equal(w.post(postBody(action)).success, false);
    assert.deepEqual(w.calls, []);
  });
}

test('both mixed old/new stamp pairs refuse before any handler; rollback pair matches', () => {
  for (const pair of [{ router: BASE_R }, { health: BASE_H }]) {
    const w = world(pair), result = w.health();
    assert.equal(result.success, false);
    assert.equal(result.code, 'PRODUCTION_MODULE_MISMATCH');
    assert.deepEqual(w.calls, []);
  }
  assert.equal(world({ router: BASE_R, health: BASE_H }).c.rtrProductionTargetCheck_(), null);
  const w = world();
  assert.equal(w.c.SYS_BUILD_VERSION_, STAMP);
  assert.equal(w.c.SYS_MODULE_BUILD_STAMPS_.find(r => r.symbol === 'SYS_BUILD_VERSION_').expected, STAMP);
  assert.equal(w.c.RTR_PRODUCTION_PROFILE_.module_stamps.find(r => r.symbol === 'SYS_BUILD_VERSION_').expected, STAMP);
  assert.equal(w.c.rtrProductionTargetCheck_(), null);
});

test('authentication, action allowlist, mixed payload and unknown-action refusals remain', () => {
  const w = world();
  assert.equal(w.post({ action: ACTIONS[0] }).code, 'ACCESS_SESSION_REQUIRED');
  assert.equal(w.post(postBody('no.such.action')).code, 'PRODUCTION_ACTION_NOT_ENABLED');
  assert.equal(w.post({ ...postBody('shippingPlan.mixedCartons.save'), packing_version: 'INVALID' }).code, 'MIXED_PACKING_VERSION_INVALID');
  assert.equal(w.c.sysProbeRequested_({ probe_actions: ['no.such.action'] }).all_present, false);
  assert.deepEqual(w.calls, []);
});
