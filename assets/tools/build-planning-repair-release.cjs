'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/';
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const put = (rel, text) => { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const c = {}; vm.runInNewContext(read(gs + '01_router.gs'), c);
const profile = JSON.parse(JSON.stringify(c.RTR_PRODUCTION_PROFILE_)), prior = JSON.parse(JSON.stringify(profile));
const bundle = {}; vm.runInNewContext(read(gs + '90_generated_supply_planning_bundle.gs'), bundle);
const stamp = profile.module_stamps.find(m => m.symbol === 'KM_BUNDLE_CONTENT_HASH_');
assert(stamp); stamp.expected = bundle.KM_BUNDLE_CONTENT_HASH_;
const shippedOwners = {'01_router.gs':'RTR_BUILD_VERSION_','13_procurement_handlers.gs':'PROC_BUILD_VERSION_',
  '42_api_v1_recommendation_workspace.gs':'RECO_WS_BUILD_VERSION_','43_api_v1_gap_materialization.gs':'GAP_MAT_BUILD_VERSION_',
  '46_api_v1_gap_materialization_job.gs':'GAP_JOB_BUILD_VERSION_','56_api_v1_ai_plan_first_layer.gs':'APL_BUILD_VERSION_',
  '63_api_v1_system_health.gs':'SYS_BUILD_VERSION_','90_generated_supply_planning_bundle.gs':'KM_BUNDLE_CONTENT_HASH_',
  '95_po_main_install.gs':'PO_MAIN_INSTALL_BUILD_'};
const healthContext = {}; vm.runInNewContext(read(gs + '63_api_v1_system_health.gs'), healthContext);
for (const [file, symbol] of Object.entries(shippedOwners)) {
  const declared = new RegExp('var\\s+' + symbol + '\\s*=\\s*[\x27\x22]([^\x27\x22]+)').exec(read(gs + file));
  const pin = profile.module_stamps.find(m => m.symbol === symbol);
  assert(declared && pin && pin.optional === false && pin.expected === declared[1], 'SHIPPED_MODULE_MISMATCH: ' + file);
  const healthPin = healthContext.SYS_MODULE_BUILD_STAMPS_.find(m => m.symbol === symbol);
  assert(healthPin && healthPin.optional !== true && (symbol === 'KM_BUNDLE_CONTENT_HASH_' || healthPin.expected === declared[1]), 'SHIPPED_HEALTH_MISMATCH: ' + file);
}
const body = { ...profile }; delete body.policy_sha256; profile.policy_sha256 = sha(JSON.stringify(body));
assert.deepEqual(profile.allowed, prior.allowed); assert.deepEqual(profile.reads, prior.reads);
const router = read(gs + '01_router.gs');
const declaration = /var RTR_PRODUCTION_PROFILE_ = \{[\s\S]*?\n\};/;
assert(declaration.test(router)); put(gs + '01_router.gs', router.replace(declaration, 'var RTR_PRODUCTION_PROFILE_ = ' + JSON.stringify(profile, null, 2) + ';'));
const health = read(gs + '63_api_v1_system_health.gs');
const hashRow = /("symbol": "KM_BUNDLE_CONTENT_HASH_",\s*"expected": ")[a-f0-9]{64}(")/;
assert(hashRow.test(health)); put(gs + '63_api_v1_system_health.gs', health.replace(hashRow, '$1' + stamp.expected + '$2'));
const client = read('production-config.js'); assert(client.includes(prior.policy_sha256) || client.includes(profile.policy_sha256));
put('production-config.js', client.replace(prior.policy_sha256, profile.policy_sha256));
const record = JSON.parse(read('assets/specs/active/po-main-release-policy.json')); record.policy_sha256 = profile.policy_sha256;
put('assets/specs/active/po-main-release-policy.json', JSON.stringify(record, null, 2) + '\n');
const names = ['01_router.gs','13_procurement_handlers.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','46_api_v1_gap_materialization_job.gs',
  '56_api_v1_ai_plan_first_layer.gs','63_api_v1_system_health.gs','90_generated_supply_planning_bundle.gs','95_po_main_install.gs'];
const output = 'output/planning-repair-20261210/GS-UPDATE', hashes = {};
for (const name of names) { const text = read(gs + name); new vm.Script(text, { filename: name }); put(output + '/' + name, text); hashes[name] = sha(text); }
put(output + '/MANIFEST.json', JSON.stringify({ release: 'PLANNING-REPAIR-20261210', policy_sha256: profile.policy_sha256, files: hashes,
  deployed_by_agent: false, permissions_changed: false, business_writes: 0, required_headers: ['t1_demand_qty','t2_demand_qty','t3_demand_qty','t4_demand_qty'] }, null, 2) + '\n');
put(output + '/INSTALL.md', read('docs/handoffs/PLANNING_PO_REPAIR_20261210.md').replaceAll('../../assets/specs/active/apps-script/', './'));
console.log(JSON.stringify({ output, files: names, policy_sha256: profile.policy_sha256, bundle: stamp.expected }));
const recovery = 'output/module-read-recovery-20261210/GS-UPDATE';
const recoveryFiles = ['01_router.gs','56_api_v1_ai_plan_first_layer.gs','63_api_v1_system_health.gs','96_owner_readonly_module_report.gs'];
const recoveryHashes = {};
for (const name of recoveryFiles) { const text = read(gs + name); new vm.Script(text); put(recovery + '/' + name, text); recoveryHashes[name] = sha(text.replace(/\r\n/g, '\n')); }
put(recovery + '/MANIFEST.json', JSON.stringify({release:'APL-IDENTITY-REPAIR-20261210', files:recoveryHashes,
  required_updates:recoveryFiles.slice(0,3), optional_editor_diagnostic:recoveryFiles[3], policy_sha256:profile.policy_sha256,
  deployed_by_agent:false, business_writes:0, schedules_changed:false}, null, 2) + '\n');
put(recovery + '/INSTALL.md', read('docs/handoffs/APL_IDENTITY_RECOVERY_20261210.md').replaceAll('../../assets/specs/active/apps-script/', './'));
