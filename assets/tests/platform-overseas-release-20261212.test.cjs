'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), test = require('node:test');
const read = p => fs.readFileSync(p, 'utf8'), gs = 'assets/specs/active/apps-script/';
const parent = '81b6dbe2dd123464292021209da6ab9fc61558bf3de4e206f06e8e7b14d860df';
test('all changed modules have the same expected identity in router and health', () => {
  const router = {}; vm.runInNewContext(read(gs + '01_router.gs'), router);
  const health = JSON.parse(/var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?\n\]);/.exec(read(gs + '63_api_v1_system_health.gs'))[1]);
  for (const [file, symbol] of [['42_api_v1_recommendation_workspace.gs', 'RECO_WS_BUILD_VERSION_'], ['43_api_v1_gap_materialization.gs', 'GAP_MAT_BUILD_VERSION_'], ['46_api_v1_gap_materialization_job.gs', 'GAP_JOB_BUILD_VERSION_']]) {
    const stamp = new RegExp('var ' + symbol + ' = ["\x27]([^"\x27]+)["\x27]').exec(read(gs + file))[1];
    assert.match(stamp, /-PLATFORM3PL1(?:-ONGOINGT21)?(?:-READFIX1)?(?:-STOCKDISPLAY1)?(?:-ONGOINGPERF1)?$/);
    assert.equal(router.RTR_PRODUCTION_PROFILE_.module_stamps.find(s => s.symbol === symbol).expected, stamp);
    assert.equal(health.find(s => s.symbol === symbol).expected, stamp);
  }
});
function guard(overrides = {}) {
  const window = { KM: { passwordAccess: { assertWriteAllowed() {} } } };
  const ctx = vm.createContext({ window, URL, location: { href: 'https://fixture.invalid/' }, navigator: {}, document: { readyState: 'loading', addEventListener() {}, querySelectorAll: () => [] } });
  vm.runInContext(read('production-config.js'), ctx);
  const c = window.KM_PRODUCTION_CONFIG_;
  const gate = { environment: 'KM_PRODUCTION', profile_id: c.profile_id, policy_sha256: c.policy_sha256, db_fp: c.db_fp,
    bound_equals_constant: true, module_stamps_ok: true, flat_v2: true, administration_enabled: false, ai_plan_enabled: false, order_planning_ai_plan_enabled: true, ...overrides };
  window.fetch = async () => ({ json: async () => ({ success: true, production_gate: gate }) });
  vm.runInContext(read('production-guard.js'), ctx); return window.KM_PRODUCTION_GUARD_;
}
test('exact parent stays readable but cannot generate AI plans', async () => {
  const g = guard({ policy_sha256: parent }); await g.ready();
  assert.equal(g.isActionAllowed('recommendation.workspace.get'), true);
  assert.equal(g.isActionAllowed('orderPlanningGap.job.start'), true);
  assert.equal(g.isActionAllowed('requestOrderDraft.job.start'), false);
  assert.equal(g.isActionAllowed('unknown.action'), false);
});
test('matched policy permits AI only after identity checks', async () => {
  const g = guard(); await g.ready(); assert.equal(g.isActionAllowed('requestOrderDraft.job.start'), true);
  for (const patch of [{ policy_sha256: parent + 'x' }, { module_stamps_ok: false }, { db_fp: 'wrong' }, { bound_equals_constant: false }]) await assert.rejects(guard(patch).ready(), /PRODUCTION_IDENTITY_MISMATCH/);
});
