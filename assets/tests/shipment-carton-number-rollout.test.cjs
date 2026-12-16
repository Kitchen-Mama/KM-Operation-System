'use strict';

const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {verify, profileFrom} = require('../tools/package-shipment-carton-number.cjs');

const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const gitRead = file => execFileSync('git', ['show', '37f6661f09040a92e706763882784c80306dba62:' + file], {cwd: root, encoding:'utf8'});
const guardSource = read('production-guard.js');
const oldGuardSource = gitRead('production-guard.js');
const configFrom = source => {
  const window = {};
  vm.runInNewContext(source, {window});
  return JSON.parse(JSON.stringify(window.KM_PRODUCTION_CONFIG_));
};
const previous = configFrom(gitRead('production-config.js'));
const current = configFrom(read('production-config.js'));
const code = 'PRODUCTION_MIXED_NUMBERING_BACKEND_UPDATE_REQUIRED';
const previousGate = {
  environment: previous.environment, profile_id: previous.profile_id,
  policy_sha256: previous.policy_sha256, db_fp: previous.db_fp,
  bound_equals_constant: true, module_stamps_ok: true, flat_v2: true,
  administration_enabled: false, ai_plan_enabled: false, order_planning_ai_plan_enabled: true
};
const newGate = {...previousGate, policy_sha256: current.policy_sha256, mixed_carton_numbering_enabled: true};

function harness(gate, {config = current, source = guardSource, writeDenied = false, identityError = null} = {}) {
  const calls = [];
  const button = {hidden:true, style:{}};
  const window = {
    KM_PRODUCTION_CONFIG_: config,
    KM: {passwordAccess: {assertWriteAllowed() {
      if (writeDenied) throw new Error('WRITE_DENIED');
    }}},
    fetch: async (url, init) => {
      calls.push({url, method:init.method, body:init.body && JSON.parse(init.body)});
      return {json: async () => identityError || {success:true, production_gate:gate}, ok:true};
    }
  };
  vm.runInNewContext(source, {window, URL, location: {href:'https://example.test/'}, navigator: {}, document: {
    readyState:'loading', addEventListener() {},
    querySelectorAll: selector => selector === '#ro-ai-plan-btn' ? [button] : []
  }});
  const guard = window.KM_PRODUCTION_GUARD_;
  const post = (action, fields) => window.fetch(config.endpoint, {
    method:'POST', body:JSON.stringify({action, ...fields})
  });
  return {guard, calls, button, post, window};
}

test('new profile binds exact stamps, publishes the core numbering API and adds no authorization', () => {
  verify();
  const router = 'assets/specs/active/apps-script/01_router.gs';
  const oldProfile = profileFrom(gitRead(router));
  const currentProfile = profileFrom(read(router));
  assert.equal(previous.policy_sha256, '62adde03be1e67348704ca1c2e20c4daf35d51461e5a8eb2662e41877372971a');
  assert.deepEqual(current.allowed, previous.allowed);
  assert.deepEqual(current.reads, previous.reads);
  assert.deepEqual(currentProfile.blocked, oldProfile.blocked);
  const {policy_sha256, module_stamps, mixed_carton_numbering_enabled, ...unchanged} = currentProfile;
  const {policy_sha256:oldHash, module_stamps:oldStamps, ...oldUnchanged} = oldProfile;
  assert.deepEqual(unchanged, oldUnchanged);
  assert.deepEqual(module_stamps.filter((x,i) => x.expected !== oldStamps[i].expected).map(x => x.symbol).sort(),
    ['KM_BUNDLE_CONTENT_HASH_', 'RTR_BUILD_VERSION_', 'SHIPMENT_BUILD_VERSION_', 'SYS_BUILD_VERSION_']);
  const bundleFile = 'assets/specs/active/apps-script/90_generated_supply_planning_bundle.gs';
  const bundleModules = source => JSON.parse(source.match(/^var KM_BUNDLE_INFO = (.+);/m)[1]).modules;
  const oldModules = bundleModules(gitRead(bundleFile));
  const newModules = bundleModules(read(bundleFile));
  assert.deepEqual(newModules.map(m => m.module), oldModules.map(m => m.module));
  assert.deepEqual(newModules.filter((m,i) => m.sha256 !== oldModules[i].sha256).map(m => m.module), ['mixed-carton-packing']);
  assert.match(read(router), /mixed_carton_numbering_enabled: ready &&/);
  const entry = read('index.html');
  for (const name of ['production-config.js', 'production-guard.js', 'mixed-carton-packing.js', 'shipping-history.js']) {
    assert.ok(entry.includes(name + '?v=shipment-carton-number-20261216-v1'));
  }
});

test('verified v402 gets the exact previous action and AI flag behavior', async () => {
  for (const aiEnabled of [true, false]) {
    const gate = {...previousGate, order_planning_ai_plan_enabled:aiEnabled, mixed_carton_numbering_enabled:true};
    const old = harness(gate, {source:oldGuardSource, config:previous});
    const next = harness(gate);
    assert.equal(next.guard.canEditMixedCartonNumbers(), false);
    await Promise.all([old.guard.ready(), next.guard.ready()]);
    assert.equal(next.guard.canEditMixedCartonNumbers(), false, 'Old hash cannot advertise new field');
    for (const action of [...new Set([...previous.allowed, 'unapproved.action'])]) {
      assert.equal(next.guard.isActionAllowed(action), old.guard.isActionAllowed(action), action);
    }
    assert.equal(next.button.hidden, old.button.hidden);
    assert.equal(next.button.hidden, !aiEnabled);
  }
});

test('v402 preserves Send, factory, scoped AI and ordinary Shipment dispatch; new field never dispatches', async () => {
  const {post, calls} = harness(previousGate);
  await post('requestOrder.send.orchestrate', {});
  await post('adjustFactoryInventory', {});
  await post('updateShipment', {shipment_id:'synthetic', note:'unchanged behavior'});
  await post('requestOrderDraft.job.start', {payload:{scope:{company:'SYN', country:'US', marketplace:'TEST'}}});
  await assert.rejects(post('requestOrderDraft.job.start', {payload:{scope:{company:'All', country:'US', marketplace:'TEST'}}}), /PRODUCTION_ORDER_AI_SCOPE_REFUSED/);
  await assert.rejects(post('automationSchedule.update', {payload:{key:'not-an-approved-schedule'}}), /PRODUCTION_LIVE_SCHEDULE_SCOPE_REFUSED/);
  for (const fields of [{packing_carton_numbers:[2]}, {packing_carton_numbers:null}, {payload:{packing_carton_numbers:[]}}]) {
    await assert.rejects(post('updateShipment', fields), {productionCode:code});
  }
  assert.deepEqual(calls.slice(1).map(x => x.body.action), [
    'requestOrder.send.orchestrate', 'adjustFactoryInventory', 'updateShipment', 'requestOrderDraft.job.start'
  ]);
});

test('only exact new verified identity with both feature flags can dispatch the field', async () => {
  const good = harness(newGate);
  assert.equal(good.guard.canEditMixedCartonNumbers(), false);
  await good.guard.ready();
  assert.equal(good.guard.canEditMixedCartonNumbers(), true);
  await good.post('updateShipment', {shipment_id:'synthetic', packing_carton_numbers:[3], expected_updated_at:'synthetic-token'});
  assert.deepEqual(good.calls.at(-1).body.packing_carton_numbers, [3]);
  const noClientFlag = harness(newGate, {config:{...current, mixed_carton_numbering_enabled:false}});
  const noServerFlag = harness({...newGate, mixed_carton_numbering_enabled:false});
  for (const unavailable of [noClientFlag, noServerFlag]) {
    await assert.rejects(unavailable.post('updateShipment', {packing_carton_numbers:[1]}), {productionCode:code});
    assert.equal(unavailable.guard.canEditMixedCartonNumbers(), false);
    assert.equal(unavailable.calls.length, 1);
  }
  const locked = harness(newGate, {writeDenied:true});
  await assert.rejects(locked.post('updateShipment', {packing_carton_numbers:[1]}), /WRITE_DENIED/);
  assert.deepEqual(locked.calls, []);
});

test('unknown/older policy, wrong profile or environment, or partial deployment refuses before dispatch', async () => {
  for (const patch of [
    {policy_sha256:'0'.repeat(64)}, {policy_sha256:'d82cd0bcd8c5d1220ba4c443b3eccc98b2c24dccb6b373553186d0c39bd3e599'},
    {profile_id:'other-profile'}, {environment:'SANDBOX'}, {db_fp:'different-target'},
    {module_stamps_ok:false}, {bound_equals_constant:false}, {flat_v2:false}
  ]) {
    const harnessed = harness({...newGate, ...patch});
    await assert.rejects(harnessed.post('requestOrder.send.orchestrate', {}), {productionCode:'PRODUCTION_IDENTITY_MISMATCH'});
    assert.equal(harnessed.calls.length, 1);
    assert.equal(harnessed.guard.canEditMixedCartonNumbers(), false);
  }
});

test('new router and bundle with v402 Shipment module fail the actual stamp check and client capability', async () => {
  const file = 'assets/specs/active/apps-script/01_router.gs';
  const router = read(file);
  const profile = profileFrom(router);
  const targetCheckSource = router.slice(router.indexOf('function rtrProductionTargetCheck_()'), router.indexOf('function rtrWithProductionGate_(out)'));
  const stamps = Object.fromEntries(profile.module_stamps.map(p => [p.symbol, p.expected]));
  const ctx = vm.createContext({
    RTR_PRODUCTION_PROFILE_:profile, SpreadsheetApp:{getActiveSpreadsheet:() => ({getId:() => 'synthetic-db-id'})},
    prodExpectedDbId_:() => 'synthetic-db-id', rtrSha256Hex_:() => profile.db_fp,
    sysGlobalValue_:name => stamps[name], requestOrderDraftV2FlatCutoverEnabled_:() => true
  });
  vm.runInContext(targetCheckSource, ctx);
  assert.equal(ctx.rtrProductionTargetCheck_(), null);
  assert.equal(ctx.rtrProductionGateInfo_().mixed_carton_numbering_enabled, true);

  stamps.SHIPMENT_BUILD_VERSION_ = profileFrom(gitRead(file)).module_stamps.find(p => p.symbol === 'SHIPMENT_BUILD_VERSION_').expected;
  const problem = ctx.rtrProductionTargetCheck_();
  assert.equal(problem.code, 'PRODUCTION_MODULE_MISMATCH');
  assert.deepEqual([...problem.modules], ['SHIPMENT_BUILD_VERSION_']);
  const partial = ctx.rtrProductionGateInfo_();
  assert.equal(partial.mixed_carton_numbering_enabled, false);
  const client = harness(partial, {identityError:{success:false, ...problem}});
  await assert.rejects(client.post('updateShipment', {packing_carton_numbers:[1]}), {productionCode:'PRODUCTION_MODULE_MISMATCH'});
  assert.equal(client.guard.canEditMixedCartonNumbers(), false);
  assert.equal(client.calls.length, 1);
});

test('an in-flight caller mutation cannot swap in an unchecked request body', async () => {
  const old = harness(previousGate);
  const request = {method:'POST', body:JSON.stringify({action:'updateShipment', note:'checked'})};
  const posted = old.window.fetch(current.endpoint, request);
  request.body = JSON.stringify({action:'updateShipment', packing_carton_numbers:[3]});
  await posted;
  assert.deepEqual(old.calls.at(-1).body, {action:'updateShipment', note:'checked'});
});
